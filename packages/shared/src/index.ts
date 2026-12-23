// @menehune/shared: types and helpers shared by the web app and the API (design.md "shared").
export { parseEnv } from './env';
export type { EnvSource } from './env';
export { ERROR_CODES, ERROR_HTTP_STATUS, isApiErrorBody } from './errors';
export type { ApiErrorBody, ErrorCode } from './errors';
export {
  effectivePrecision,
  FUZZ_RADIUS_METERS,
  GEO_DATASET_VERSIONS,
  isValidLatLon,
  LAND_TOLERANCE_METERS,
  PREFECTURE_NAMES_EN,
  WEATHER_CONDITIONS,
  WEATHER_GRID_DEGREES,
  WEATHER_RETRY_WINDOW_HOURS,
} from './locations';
export type {
  LatLon,
  LocationInput,
  PlaceName,
  PublicLocation,
  WeatherCondition,
  WeatherView,
} from './locations';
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
export {
  checkCommentBody,
  checkPostBody,
  COMMENT_BODY_MAX_LENGTH,
  COMMENT_INDENT_MAX_DEPTH,
  COMMENTS_PER_HOUR,
  DELETED_CONTENT_RETENTION_DAYS,
  isAllowedTargetDate,
  LIST_PAGE_SIZE,
  MAX_COMMENTS_PER_POST,
  NOTICE_RETENTION_DAYS,
  POST_BODY_MAX_LENGTH,
  POSTS_PER_HOUR,
  RECENT_POSTS_LIMIT,
  targetDateRange,
  todayInJst,
} from './posts';
export type { BodyCheck, IsoDate } from './posts';
