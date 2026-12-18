// @menehune/shared: types and helpers shared by the web app and the API (design.md "shared").
export { parseEnv } from './env';
export type { EnvSource } from './env';
export { ERROR_CODES, ERROR_HTTP_STATUS, isApiErrorBody } from './errors';
export type { ApiErrorBody, ErrorCode } from './errors';
export {
  checkDisplayName,
  DEFAULT_LOCATION_PRECISION,
  DISPLAY_NAME_MAX_LENGTH,
  isLocationPrecision,
  LOCATION_PRECISIONS,
  SESSION_COOKIE_NAMES,
  truncateDisplayName,
} from './member';
export type { DisplayNameCheck, LocationPrecision } from './member';
