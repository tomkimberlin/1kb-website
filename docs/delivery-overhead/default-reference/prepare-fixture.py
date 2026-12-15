from pathlib import Path
import argparse, hashlib, json, shutil
from datetime import datetime, timezone, timedelta
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID
parser=argparse.ArgumentParser();parser.add_argument('--repo',type=Path,required=True);parser.add_argument('--out',type=Path,required=True);args=parser.parse_args()
root=args.repo.resolve();out=args.out.resolve()
assert not out.exists();out.mkdir(mode=0o755)
(out/'public').mkdir();(out/'empty-cache').mkdir()
for name in ['index.html','index.html.br','index.html.gz','index.html.deflate','representations.json']:
 shutil.copyfile(root/'public'/name,out/'public'/name)
shutil.copyfile(root/'server/site.js',out/'public/site.js')
now=datetime.now(timezone.utc)
def key():return ec.generate_private_key(ec.SECP256R1())
def name(text):return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,text)])
rk,ik,lk,wrongkey=key(),key(),key(),key()
def certificate(subject,issuer,pub,signer,ca,path=None,san=False):
 b=x509.CertificateBuilder().subject_name(subject).issuer_name(issuer).public_key(pub).serial_number(x509.random_serial_number()).not_valid_before(now-timedelta(minutes=5)).not_valid_after(now+timedelta(days=7)).add_extension(x509.BasicConstraints(ca=ca,path_length=path),critical=True).add_extension(x509.SubjectKeyIdentifier.from_public_key(pub),critical=False).add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(signer.public_key()),critical=False)
 if ca:b=b.add_extension(x509.KeyUsage(False,False,False,False,False,True,True,False,False),critical=True)
 else:b=b.add_extension(x509.KeyUsage(True,False,False,False,False,False,False,False,False),critical=True).add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),critical=False).add_extension(x509.SubjectAlternativeName([x509.DNSName('tomkimberlin.com')]),critical=False)
 return b.sign(signer,hashes.SHA256())
rn,inn,ln=name('1KB comparison test root'),name('1KB comparison test intermediate'),name('tomkimberlin.com')
rc=certificate(rn,rn,rk.public_key(),rk,True,1);ic=certificate(inn,rn,ik.public_key(),rk,True,0);lc=certificate(ln,inn,lk.public_key(),ik,False)
wc=certificate(name('Unrelated test root'),name('Unrelated test root'),wrongkey.public_key(),wrongkey,True,1)
pem=lambda c:c.public_bytes(serialization.Encoding.PEM)
(out/'root.pem').write_bytes(pem(rc));(out/'chain.pem').write_bytes(pem(lc)+pem(ic));(out/'wrong-root.pem').write_bytes(pem(wc))
(out/'key.pem').write_bytes(lk.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
# Only generated fixture material; its enclosing remote staging directory is private.
(out/'key.pem').chmod(0o644)
stock_global='''user nginx;
worker_processes 1;
error_log /dev/stderr warn;
pid /tmp/nginx.pid;
events { worker_connections 1024; }
http {
 client_body_temp_path /tmp/client_temp;
 proxy_temp_path /tmp/proxy_temp;
 fastcgi_temp_path /tmp/fastcgi_temp;
 uwsgi_temp_path /tmp/uwsgi_temp;
 scgi_temp_path /tmp/scgi_temp;
 include /etc/nginx/mime.types;
 default_type application/octet-stream;
 access_log /dev/stdout;
 sendfile on;
 keepalive_timeout 65;
 server {
  listen 127.0.0.1:8443 ssl;
  http2 on;
  server_name tomkimberlin.com;
  ssl_certificate /fixture/chain.pem;
  ssl_certificate_key /fixture/key.pem;
  LOCATION
 }
}
'''
(out/'stock-identity.conf').write_text(stock_global.replace('LOCATION','location / { root /fixture/public; index index.html index.htm; }'))
(out/'stock-brotli.conf').write_text(stock_global.replace('LOCATION','location = / { root /fixture/public; try_files /index.html.br =404; default_type text/html; add_header Content-Encoding br; }'))
production=(root/'server/nginx.conf').read_text();common=production.split('http {\n',1)[1].split('\n    acme_issuer ',1)[0]
common=common.replace('/srv/current/','/fixture/public/')
# The isolated fixture has no production state mount.
common=common.replace('state=/acme/page-views.json;', 'state=/tmp/page-views.json;')
locations=production.split('ssl_certificate_compression_brotli_cache /tls/compressed;',1)[1].split('\n    }',1)[0]
locations=locations.replace('/srv/current/', '/fixture/public/')
assert 'try_files $page_file @page_handler;' in locations and 'listen ' not in locations
optimized='''load_module /usr/lib/nginx/modules/ngx_http_js_module.so;
load_module /usr/lib/nginx/modules/ngx_http_headers_more_filter_module.so;
worker_processes 1;
error_log /dev/stderr warn;
pid /tmp/nginx.pid;
events { worker_connections 1024; }
http {
 client_body_temp_path /tmp/client_temp;
 proxy_temp_path /tmp/proxy_temp;
 fastcgi_temp_path /tmp/fastcgi_temp;
 uwsgi_temp_path /tmp/uwsgi_temp;
 scgi_temp_path /tmp/scgi_temp;
'''+common+'''
 server {
  listen 127.0.0.1:8443 ssl;
  http2 on;
  server_name tomkimberlin.com;
  ssl_certificate /fixture/chain.pem;
  ssl_certificate_key /fixture/key.pem;
  ssl_certificate_compression on;
  ssl_certificate_compression_brotli_cache /fixture/empty-cache;
'''+locations+'''
 }
}
'''
(out/'optimized.conf').write_text(optimized)
# Reuse the reviewed October wire probe directly. Changes in the gallery
# collector must not silently change a longitudinal comparison.
probe = Path(__file__).with_name('probe.py').read_bytes()
expected = json.loads(Path(__file__).resolve().parents[1].joinpath('default-reference-20261026.json').read_text())['software']['client']['probeSha256']
if hashlib.sha256(probe).hexdigest() != expected:
    raise ValueError('The frozen HTTP/2 probe changed')
(out/'probe.py').write_bytes(probe)
manifest={'probeSha256':expected,'certificateDERBytes':{'leaf':len(lc.public_bytes(serialization.Encoding.DER)),'intermediate':len(ic.public_bytes(serialization.Encoding.DER)),'root':len(rc.public_bytes(serialization.Encoding.DER))},'certificateChainSha256':hashlib.sha256((out/'chain.pem').read_bytes()).hexdigest(),'testOnlyCA':True,'productionKeysAccessed':False,'optimizedCache':'Empty fixture cache; normal certificate compression fallback, no production cache copied.'}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(json.dumps(manifest,indent=2))

files=sorted(p for p in out.rglob('*') if p.is_file() and p.name!='SHA256SUMS')
(out/'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  input/'+str(p.relative_to(out))+'\n' for p in files))
