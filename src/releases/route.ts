export const LATEST_PATH = '/api/v1/app-releases/latest';
export function isLatestRequest(request: { method: string; path: string }) {
  return request.method === 'GET' && request.path === LATEST_PATH;
}
