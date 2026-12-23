// LocationRoute（design.md「LocationRoute」）：地点の確かめ（フォーム）と、区域の形（地図）の窓口（1.14、2.5、5.4、13.4）。
//   - POST /locations/preview：地名、実際の精度、国外かどうかを返す。sameOriginGuard と requireMember を付け、
//     他のサイトからと未ログインの要求を、入力を見る前に拒む。緯度経度を URL（転送の記録など）に残さないため POST にし、
//     利用回数は書き込みとして数える（http/rate-limit.ts はメソッドで分ける）
//   - GET /geo/areas/:kind/:code（kind は municipality か prefecture）と GET /geo/countries/:code：区域の形。
//     公開のデータなので未ログインでも読め、1 日キャッシュさせる。ないコードと知らない kind は 404
// 誤りの写し（design.md「Error Handling」）：
//   - 入力の形の誤り、範囲の外、陸から遠い地点は、fields.location の 400（1.13、1.14）
//   - 区域のデータがない（GeoDataMissingError）ときは 503 error.unavailable。ログは `geo data missing` だけ
// ログに緯度経度と地名を出さない（4.3）
import { zValidator } from '@hono/zod-validator';
import type { DbHandle } from '@menehune/db';
import type { MessageKey } from '@menehune/i18n';
import { Hono, type Context } from 'hono';
import type { AuthService } from '../auth/better-auth';
import type { MemberStore } from '../auth/members';
import { ApiError } from '../http/errors';
import type { Logger } from '../http/logger';
import { memberMiddleware, requireMember, sameOriginGuard, type MemberEnv } from '../http/member';
import { createGeoLookup, GeoDataMissingError, type AreaShape } from '../locations/geo-lookup';
import type { PostLocationService } from '../locations/post-location-service';
import { locationInputSchema } from './post-location-weather-schemas';

export interface LocationRouteDeps {
  db: DbHandle;
  logger: Logger;
  auth: AuthService;
  members: MemberStore;
  /** 変更の要求で許す origin（WEB_ORIGIN を含む） */
  trustedOrigins: readonly string[];
  /** 位置のサービス（createPostLocationService） */
  locations: PostLocationService;
}

/** 区域の形の Cache-Control（1 日。design.md「Performance & Scalability」） */
const AREA_SHAPE_CACHE_CONTROL = 'public, max-age=86400';

/** 区域の形の窓口で受け付ける kind（国は /geo/countries/:code で読む） */
const AREA_KINDS = new Set(['municipality', 'prefecture'] as const);
type AreaKind = 'municipality' | 'prefecture';
const isAreaKind = (value: string): value is AreaKind => (AREA_KINDS as ReadonlySet<string>).has(value);

const locationFieldError = (key: MessageKey) => new ApiError('bad_request', 'error.validation', { fields: { location: key } });
const notFound = () => new ApiError('not_found', 'error.not-found');

interface ValidationResult {
  success: boolean;
  error?: { issues: readonly { path: readonly PropertyKey[] }[] };
}

/**
 * zValidator に渡す hook。位置の入力の形の誤りを、fields.location の 400 にする。
 * 精度だけの誤りは precision-invalid、緯度経度の誤り（数でない、有限でない、小数 7 桁以上、欠け）は out-of-range
 */
function locationValidationHook(result: ValidationResult): void {
  if (result.success) return;
  const issues = result.error?.issues ?? [];
  const precisionOnly = issues.length > 0 && issues.every((issue) => issue.path[0] === 'precision');
  throw locationFieldError(precisionOnly ? 'location.error.precision-invalid' : 'location.error.out-of-range');
}

/** 区域の形を、1 日のキャッシュの指定つきで返す。なければ 404（キャッシュを指定しない） */
function shapeResponse(c: Context, shape: AreaShape | null) {
  if (shape === null) throw notFound();
  c.header('Cache-Control', AREA_SHAPE_CACHE_CONTROL);
  return c.json(shape, 200);
}

export function locationRoute(deps: LocationRouteDeps) {
  const geo = createGeoLookup(deps.db.db);
  const guard = sameOriginGuard(deps.trustedOrigins);
  const readMember = memberMiddleware({ auth: deps.auth, members: deps.members });

  /** 区域のデータがないときの失敗を 503 にする。ほかの例外はそのまま投げる（errorHandler の 500） */
  function unavailableIfGeoMissing(err: unknown): never {
    if (err instanceof GeoDataMissingError) {
      deps.logger.warn('geo data missing');
      throw new ApiError('unavailable', 'error.unavailable');
    }
    throw err;
  }

  return (
    new Hono<MemberEnv>()
      // 地点の確かめ（1.14、2.5、13.4）。国外の地点は国として公開する精度（effective）と abroad: true を返す
      .post('/locations/preview', guard, readMember, requireMember, zValidator('json', locationInputSchema, locationValidationHook), async (c) => {
        const outcome = await deps.locations.preview(c.req.valid('json')).catch(unavailableIfGeoMissing);
        if (!outcome.ok) throw locationFieldError(`location.error.${outcome.reason}`);
        // 入力した地点から決まる応答なので、途中で保存させない
        c.header('Cache-Control', 'no-store');
        return c.json(outcome.value, 200);
      })
      // 市区町村と都道府県の形（5.4）
      .get('/geo/areas/:kind/:code', async (c) => {
        const kind = c.req.param('kind');
        if (!isAreaKind(kind)) throw notFound();
        return shapeResponse(c, await geo.areaShape(kind, c.req.param('code')));
      })
      // 国の形（5.4）
      .get('/geo/countries/:code', async (c) => shapeResponse(c, await geo.countryShape(c.req.param('code'))))
  );
}
