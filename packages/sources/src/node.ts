export {
  createSocksRoutedFetch,
  DEFAULT_SOCKS_PROXY_HOSTS,
  describeSocksProxyUrl,
  getSocksProxyStatus,
  hostnameUsesSocksProxy,
  normalizeSocksProxyUrl,
  resolveFetchFromEnv,
  resolveSocksProxyUrl
} from './socks-proxy'
export type { SocksProxyStatus, SocksRoutedFetchOptions } from './socks-proxy'
