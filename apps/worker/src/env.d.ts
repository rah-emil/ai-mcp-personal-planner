/** Optional secrets. Without them everything works except push notifications. */
interface Env {
  /** Contents of the .p8 key from the Apple Developer account. */
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
}
