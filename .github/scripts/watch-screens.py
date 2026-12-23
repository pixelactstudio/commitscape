import subprocess, sys, threading, time

done = []
p = subprocess.Popen(sys.argv[1:], stderr=subprocess.PIPE, text=True)
start = time.time()


def read():
    for line in p.stderr:
        done.append(line.strip())


threading.Thread(target=read, daemon=True).start()
peak = {}
seen = 0
while p.poll() is None:
    try:
        status = dict(line.split(":", 1) for line in open(f"/proc/{p.pid}/status"))
        anon, file = (int(status[k].split()[0]) // 1024 for k in ("RssAnon", "RssFile"))
    except (KeyError, FileNotFoundError, ProcessLookupError):
        break
    now = len(done)
    if now != seen:
        for name in done[seen:now]:
            print(f"{time.time() - start:6.2f} s {name}: peak anon {peak.get('anon', 0)} MB, file {peak.get('file', 0)} MB")
        seen, peak = now, {}
    peak = {"anon": max(anon, peak.get("anon", 0)), "file": max(file, peak.get("file", 0)), "whole": max(anon + file, peak.get("whole", 0))}
    time.sleep(0.005)
print(f"{time.time() - start:6.2f} s end, code {p.wait()}, last peak {peak}")
