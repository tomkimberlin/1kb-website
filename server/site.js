// nginx preloads this immutable representation map when loading configuration.
function selectEncoding(value) {
  if (value === 'gzip, deflate, br, zstd' || value === 'gzip, deflate, br' || value === 'br') return 'br';
  if (!value) return 'identity';
  const weights = Object.create(null);
  const items = value.toLowerCase().split(',');
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const semicolon = item.indexOf(';');
    const name = (semicolon < 0 ? item : item.slice(0, semicolon)).trim();
    if (!name) continue;
    const parameter = semicolon < 0 ? null : /;\s*q\s*=([^;=]*)/.exec(item);
    const q = parameter ? Number(parameter[1]) : 1;
    weights[name] = q >= 0 && q <= 1 ? q : 0;
  }
  let selected, best = 0;
  const names = ['br', 'deflate', 'gzip'];
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const q = weights[name] === undefined ? (weights['*'] || 0) : weights[name];
    if (q > best) { selected = name; best = q; }
  }
  const identity = weights.identity;
  if (identity !== undefined && identity > best) return 'identity';
  if (selected) return selected;
  if (identity === undefined ? weights['*'] !== 0 : identity > 0) return 'identity';
  return null;
}
function empty(r, status, location) {
  r.status = status;
  r.headersOut['Content-Length'] = '0';
  if (location !== undefined) r.headersOut.Location = location;
  r.sendHeader();
  r.finish();
}
function alias(r) {
  // Keep Content-Length before Location in HTTP/1. nginx supplies the empty body.
  r.headersOut['Content-Length'] = '0';
  r.return(301, 'https://tomkimberlin.com' + r.variables.request_uri);
}
function serve(r) {
  if (r.variables.scheme === 'http' || r.variables.host === 'www.tomkimberlin.com' || r.variables.host === 'tom.kimberlin.net') {
    return empty(r,301,'https://tomkimberlin.com'+r.variables.request_uri);
  }
  if (r.method !== 'GET' && r.method !== 'HEAD') {
    r.headersOut.Allow = 'GET, HEAD';
    return empty(r,405);
  }
  if (r.uri !== '/') {
    const redirects = {'/b':'https://github.com/tomkimberlin','/a':'https://github.com/tomkimberlin/1kb-website','/o':'https://1kb.club/','/c':'mailto:tomkimberlin@gmail.com','/m':'https://github.com/tomkimberlin/Intune-Device-Workbench','/i':'https://github.com/tomkimberlin/Save-Image-As','/w':'https://euthenics.com/','/e':'https://euthenics.com/','/g':'https://github.com/tomkimberlin','/x':'https://xmr.surf/','/s':'https://github.com/tomkimberlin/1kb-website','/p':'https://paste.kimberlin.net/','/k':'https://1kb.club/'};
    if (Object.prototype.hasOwnProperty.call(redirects,r.uri)) return empty(r,301,redirects[r.uri]);
    if (r.uri === '/index.html') return empty(r,301,'/'+(r.variables.is_args||'')+(r.variables.args||''));
    return empty(r,404);
  }
  r.headersOut.Vary = 'accept-encoding';
  const encoding = selectEncoding(r.headersIn['Accept-Encoding'] || '');
  if (!encoding) return empty(r,406);
  // QPACK has a one-byte static entry for this complete UTF-8 content type.
  r.headersOut['Content-Type'] = r.httpVersion === '3.0' ? 'text/html; charset=utf-8' : 'text/html';
  r.headersOut['Cache-Control'] = 'max-age=86400';
  if (encoding !== 'identity') r.headersOut['Content-Encoding'] = encoding;
  r.return(200,Buffer.from(onekbRepresentations[encoding], 'base64'));
}
function headers(r) {
  // HTTP/2 and HTTP/3 frame the body themselves; HTTP/1 needs the length for reuse.
  if (r.httpVersion === '2.0' || r.httpVersion === '3.0') delete r.headersOut['Content-Length'];
}
// The static handler rewrites r.uri to a filename, so use the original path.
function viewMetric(r) {
  if (r.method !== 'GET' || r.status !== 200 ||
      r.variables.request_uri.split('?')[0] !== '/' ||
      r.headersIn['Sec-Fetch-Dest'] !== 'document' ||
      /prefetch/i.test((r.headersIn['Sec-Purpose'] || '') + (r.headersIn.Purpose || ''))) return '';
  const counts = ngx.shared.pageViews;
  return 'v;desc=' + counts.incr('total', 1, 0) + '.' + (counts.get('hi') || 0);
}
function hi(r) {
  if (r.method !== 'POST') {
    r.headersOut.Allow = 'POST';
    return empty(r,405);
  }
  if (r.headersIn.Origin !== 'https://tomkimberlin.com') return empty(r,403);
  r.headersOut['Content-Type'] = 'application/json';
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(200,String(ngx.shared.pageViews.incr('hi', 1, 0)));
}
export default {serve, headers, alias, viewMetric, hi};
