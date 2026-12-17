// 時刻と地点の空（design.md「AstroSky」）(7.4, 8.1–8.4, 11.1)。星図（050）が使う。
// - 天体：太陽、月、水星〜海王星の 9 つの、地表から見た視位置（その日の分点、光行差を含む）を、大気差なしの
//   地平座標（高度、方位）にする。恒星と同じく大気差を入れない
// - 回転の行列：J2000 の赤道座標から地平座標（x が北、y が西、z が天頂）への回転（歳差と章動を含む）。
//   astronomy-engine の RotationMatrix.rot は RotateVector で x' = rot[0][0]·x + rot[1][0]·y + rot[2][0]·z と
//   使う向きなので、転置して行優先にする（hor[i] = Σ_j m[i*3+j]·eqj[j]）
// - 昼間：太陽の中心の高度が、日の出・日の入りの出没の高度（rise-set.ts の sunHorizonAltitudeDeg。標高 0）より高い
// 時刻は秒に切り捨てて計算し、同じ時刻を `at` に書く
import { Body, Equator, Horizon, Observer as EngineObserver, Rotation_EQJ_HOR } from 'astronomy-engine';
import { PLANETS, type BodyId, type EqjToHorMatrix, type Observer, type SkyBody, type SkySnapshot } from './contract';
import { attempt, type AstroResult } from './result';
import { sunHorizonAltitudeDeg } from './rise-set';

/** 天体の順（SkySnapshot.bodies の順） */
const SKY_BODIES: readonly BodyId[] = Object.freeze(['sun', 'moon', ...PLANETS]);

const ENGINE_BODY: Readonly<Record<BodyId, Body>> = {
  sun: Body.Sun,
  moon: Body.Moon,
  mercury: Body.Mercury,
  venus: Body.Venus,
  mars: Body.Mars,
  jupiter: Body.Jupiter,
  saturn: Body.Saturn,
  uranus: Body.Uranus,
  neptune: Body.Neptune,
};

/** 緯度経度と標高を確かめる（findRiseSet と同じ範囲）。不正なら英語の理由、正しければ null */
function observerProblem({ latitude, longitude, heightMeters }: Observer): string | null {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return `Latitude out of range: ${String(latitude)}`;
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return `Longitude out of range: ${String(longitude)}`;
  if (!Number.isFinite(heightMeters) || heightMeters < 0) return `Height out of range: ${String(heightMeters)}`;
  return null;
}

/** 方位を [0, 360) にそろえる */
function normalizeAzimuth(azimuth: number): number {
  const normalized = azimuth % 360;
  return normalized < 0 ? normalized + 360 : normalized === 360 ? 0 : normalized;
}

function skyBody(id: BodyId, at: Date, observer: EngineObserver): SkyBody {
  const ofDate = Equator(ENGINE_BODY[id], at, observer, true, true);
  // 大気差を入れない（refraction を渡さない）
  const { altitude, azimuth } = Horizon(at, observer, ofDate.ra, ofDate.dec);
  return { id, altitudeDeg: altitude, azimuthDeg: normalizeAzimuth(azimuth) };
}

function eqjToHorMatrix(at: Date, observer: EngineObserver): EqjToHorMatrix {
  const { rot } = Rotation_EQJ_HOR(at, observer);
  const m = (i: number, j: number): number => rot[j]?.[i] ?? Number.NaN;
  return [m(0, 0), m(0, 1), m(0, 2), m(1, 0), m(1, 1), m(1, 2), m(2, 0), m(2, 1), m(2, 2)];
}

/**
 * at（UTC の時刻）に observer から見た空 (7.4, 8.1, 11.1)。
 * 地点が範囲の外なら invalid-input、ライブラリが計算できない時刻（不正な Date など）なら not-computable
 */
export function computeSky(at: Date, observer: Observer): AstroResult<SkySnapshot> {
  const problem = observerProblem(observer);
  if (problem !== null) return { ok: false, error: { code: 'invalid-input', detail: problem } };
  return attempt(() => {
    const time = new Date(Math.floor(at.getTime() / 1000) * 1000);
    const iso = time.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const engineObserver = new EngineObserver(observer.latitude, observer.longitude, observer.heightMeters);
    const bodies = SKY_BODIES.map((id) => skyBody(id, time, engineObserver));
    const sunAltitude = bodies[0]?.altitudeDeg ?? Number.NaN;
    return {
      at: iso,
      bodies,
      eqjToHor: eqjToHorMatrix(time, engineObserver),
      daytime: sunAltitude > sunHorizonAltitudeDeg(time, { ...observer, heightMeters: 0 }),
    };
  });
}
