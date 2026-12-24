// API の起動で、位置と天気の部品をつなぐ（design.md「Modified Files」の server.ts、「WeatherJob」「LocationPurgeStep」
// 「Error Handling」）(7.1, 10.2, 11.3, 11.5)。server.ts が次の順に呼ぶ
//   1. startLocationRuntime：環境変数で天気の提供元を選び（11.3）、位置のサービスを作り、天気の処理（7.1）と、
//      位置と天気の消去の手順を入れた定期的な処理（10.2）を起動する。終わるときの処理は stop() で両方のタイマーを止める
//   2. checkGeoDatasets：区域のデータの版の記録（geo_datasets）を確かめ、なければ警告のログを出す。
//      記録がなくても、DB に届かなくても、API は起動を続ける（位置の確かめと保存だけが 503 になる）
// ログに緯度経度、地名、鍵は出さない（4.3）
import { geoDatasets, type Db } from '@menehune/db';
import type { ApiEnv } from '../env';
import type { Logger } from '../http/logger';
import { startMaintenance as defaultStartMaintenance, type MaintenanceJob } from '../posts/maintenance';
import { createGeoLookup } from './geo-lookup';
import { createPostLocationService, type PostLocationService } from './post-location-service';
import { locationPurgeStep } from './purge';
import { createTimeZoneLookup } from './time-zone';
import { startWeatherJob as defaultStartWeatherJob, type WeatherJob } from './weather-job';
import { createFixedWeatherProvider, createOpenMeteoProvider, type WeatherProvider } from './weather-provider';

/** 位置と天気が使う環境変数 */
export type LocationRuntimeEnv = Pick<
  ApiEnv,
  'WEATHER_PROVIDER' | 'WEATHER_API_URL' | 'WEATHER_HISTORY_API_URL' | 'WEATHER_API_KEY' | 'LOCATION_FUZZ_SECRET'
>;

/**
 * 環境変数で天気の提供元を選ぶ（11.3）。fixed は開発と E2E 用（production では環境変数の検証が起動を拒む）。
 * options.fetch はテストで差し替える
 */
export function createWeatherProviderFromEnv(
  env: Pick<LocationRuntimeEnv, 'WEATHER_PROVIDER' | 'WEATHER_API_URL' | 'WEATHER_HISTORY_API_URL' | 'WEATHER_API_KEY'>,
  options: { fetch?: typeof fetch } = {},
): WeatherProvider {
  if (env.WEATHER_PROVIDER === 'fixed') return createFixedWeatherProvider();
  return createOpenMeteoProvider({
    forecastUrl: env.WEATHER_API_URL,
    historyUrl: env.WEATHER_HISTORY_API_URL,
    apiKey: env.WEATHER_API_KEY,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
}

export interface LocationRuntimeDeps {
  db: Db;
  env: LocationRuntimeEnv;
  logger: Logger;
  /** テストで差し替える。既定は posts/maintenance の startMaintenance */
  startMaintenance?: typeof defaultStartMaintenance;
  /** テストで差し替える。既定は weather-job の startWeatherJob */
  startWeatherJob?: typeof defaultStartWeatherJob;
}

export interface LocationRuntime {
  locations: PostLocationService;
  weatherJob: WeatherJob;
  maintenance: MaintenanceJob;
  /** 天気の処理と定期的な処理のタイマーを止める（終わるときの処理から呼ぶ。動いている回は待たない） */
  stop(): void;
}

export function startLocationRuntime(deps: LocationRuntimeDeps): LocationRuntime {
  const { db, env, logger } = deps;
  const startMaintenance = deps.startMaintenance ?? defaultStartMaintenance;
  const startWeatherJob = deps.startWeatherJob ?? defaultStartWeatherJob;

  const locations = createPostLocationService({
    db,
    geo: createGeoLookup(db),
    timeZones: createTimeZoneLookup(),
    logger,
    fuzzSecret: env.LOCATION_FUZZ_SECRET,
  });
  // 天気の取得とやり直し（7.1、7.6–7.8）。起動の 1 分後と、その後 5 分ごと。保存のあとに kick される
  const weatherJob = startWeatherJob({ db, provider: createWeatherProviderFromEnv(env), logger });
  // 保持の期間を過ぎたお知らせと削除した本文に加えて、削除から 180 日を過ぎた投稿の位置と天気、
  // 7 日を過ぎた天気の使い回しを消す（3.7、10.2、10.14、12.4）。起動の 1 分後と、その後 1 時間ごと。
  // API は 1 台だけで動かす前提。2 台以上にするときは advisory lock を足す
  const maintenance = startMaintenance(db, logger, { steps: [locationPurgeStep] });

  return {
    locations,
    weatherJob,
    maintenance,
    stop() {
      maintenance.stop();
      weatherJob.stop();
    },
  };
}

/**
 * 区域のデータの版の記録を確かめる。あれば true。記録がなければ geo data missing の警告を出して false
 * （取り込むまで、位置の確かめと保存は 503 になる）。DB に届かないときも投げずに警告を出して false
 */
export async function checkGeoDatasets(db: Db, logger: Logger): Promise<boolean> {
  try {
    const rows = await db.select({ name: geoDatasets.name }).from(geoDatasets).limit(1);
    if (rows.length > 0) return true;
    logger.warn('geo data missing', { table: 'geo_datasets' });
    return false;
  } catch (err) {
    logger.warn('geo data check failed', { err });
    return false;
  }
}
