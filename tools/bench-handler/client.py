import base64,hashlib,json,os,random,socket,ssl,statistics,time,sys
from pathlib import Path
p=Path('/bench')
ports={'baseline':10443,'candidate':10444}
SSL=ssl.create_default_context(cafile=str(p/'cert.pem'))
REPS={k:base64.b64decode(v) for k,v in json.loads((p/'representations.json').read_text()).items()}
def send(name,h,n):
    raw=f'GET / HTTP/1.1\r\nHost: tomkimberlin.com\r\nAccept-Encoding: {h}\r\n\r\n'.encode('ascii')
    with SSL.wrap_socket(socket.create_connection(('127.0.0.1',ports[name]),timeout=10),server_hostname='tomkimberlin.com') as s:
        def recv_exact(need):
            b=bytearray()
            while len(b)<need:
                chunk=s.recv(need-len(b))
                if not chunk:raise EOFError
                b.extend(chunk)
            return b
        s.sendall(raw);response=b''
        while b'\r\n\r\n' not in response:
            piece=s.recv(8192)
            if not piece:raise EOFError
            response+=piece
        head,b=response.split(b'\r\n\r\n',1)
        lines=head.decode('ascii').split('\r\n');assert lines[0].split()[1]=='200'
        fields={k.lower():v.strip() for k,v in (line.split(':',1) for line in lines[1:])}
        body=REPS[fields.get('content-encoding','identity')]
        b+=recv_exact(len(body)-len(b));assert b==body
        assert fields['cache-control']=='max-age=86400' and fields['vary']=='accept-encoding' and int(fields['content-length'])==len(body)
        msg=len(head)+4+len(body); batch=8; chunks,rest=divmod(n,batch)
        for i in range(chunks+(1 if rest else 0)):
            size=rest if i==chunks else batch
            s.sendall(raw*size); buf=recv_exact(msg*size)
            for j in range(size):assert buf[(j+1)*msg-len(body):(j+1)*msg]==body and buf[j*msg:j*msg+12]==b'HTTP/1.1 200'
def stats():
    # Only the isolated nginx and the benchmark client share this PID namespace.
    procs=[]
    for path in Path('/proc').glob('[0-9]*/cmdline'):
        try:name=path.read_bytes()
        except FileNotFoundError:continue
        if name.startswith(b'nginx: worker process'):
            vals=(path.parent/'stat').read_text().split(') ',1)[1].split()
            procs.append(sum(map(int,vals[11:13])))
    assert len(procs)==1,procs;return procs[0]
rng=random.Random(20261201)
rows=[]
profiles={'browser':'gzip, deflate, br, zstd','curl':'br','weighted':'gzip;q=1, br;q=0.8, deflate;q=0','identity':''}
for name in ports:send(name,profiles['browser'],6000)
for run in range(9):
    for profile,h in profiles.items():
        order=list(ports);rng.shuffle(order)
        for variant in order:
            before=stats();t=time.perf_counter();count=48000;send(variant,h,count);seconds=time.perf_counter()-t;after=stats()
            rows.append(dict(run=run,profile=profile,variant=variant,seconds=seconds,requests=count+1,workerTicks=after-before,clockTicksPerSecond=os.sysconf('SC_CLK_TCK')))
    print(json.dumps({'run':run,'rows':rows[-8:]}),flush=True)
