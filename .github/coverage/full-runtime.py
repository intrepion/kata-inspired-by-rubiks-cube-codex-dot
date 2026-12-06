"""Opt-in report for Chromatic's browser app and documented Python preview."""
from contextlib import closing
from http.client import HTTPConnection
import hashlib
import http.server
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
WHEEL_SHA256 = '2016745cb3ba554469d02819d78958b571792bb68e31302610e898f80dd3a573'


def preview_test(wheel, entry, report):
    if hashlib.sha256(wheel.read_bytes()).hexdigest() != WHEEL_SHA256:
        raise SystemExit('Expected the pinned coverage 7.13.1 universal wheel.')
    sys.path.insert(0, str(wheel))
    from coverage import Coverage

    class BoundedServer(http.server.ThreadingHTTPServer):
        daemon_threads = False

        def serve_forever(self):
            assert self.server_address[0] == '127.0.0.1'
            print(self.server_port, flush=True)
            self.timeout = 3
            for _ in range(3):
                self.handle_request()
            self.server_close()

    http.server.ThreadingHTTPServer = BoundedServer
    coverage = Coverage(
        branch=True, include=[str(entry)], concurrency=['thread'],
        config_file=False, data_file=None,
    )
    with coverage.collect():
        runpy.run_path(str(entry), run_name='preview_module')
        runpy.run_path(str(entry), run_name='__main__')
    coverage.json_report(outfile=str(report))


def report_runtime(wheel):
    if hashlib.sha256(wheel.read_bytes()).hexdigest() != WHEEL_SHA256:
        raise SystemExit('Expected the pinned coverage 7.13.1 universal wheel.')
    with tempfile.TemporaryDirectory(prefix='chromatic-full-coverage-') as temp:
        scratch = Path(temp)
        for name in ('index.html', 'server.py', 'tsconfig.json'):
            shutil.copyfile(ROOT / name, scratch / name)
        for stem in ('game', 'model', 'session'):
            for suffix in ('.js', '.ts'):
                name = stem + suffix
                shutil.copyfile(ROOT / name, scratch / name)
        shutil.copytree(ROOT / 'tests', scratch / 'tests')
        (scratch / '.github/coverage').mkdir(parents=True)
        shutil.copyfile(ROOT / '.github/coverage/cubie-validation.cjs',
                        scratch / '.github/coverage/cubie-validation.cjs')
        (scratch / 'tools/coverage').mkdir(parents=True)
        shutil.copyfile(ROOT / 'tools/coverage/run.mjs', scratch / 'tools/coverage/run.mjs')
        (scratch / 'tools/coverage/node_modules').symlink_to(
            ROOT / 'tools/coverage/node_modules', target_is_directory=True)
        with (scratch / 'tests/entry.test.cjs').open('a') as out:
            out.write("\nrequire('../.github/coverage/cubie-validation.cjs');\n")
        browser = subprocess.run(
            ['node', 'tools/coverage/run.mjs'], cwd=scratch,
            capture_output=True, text=True, check=True, timeout=90,
        )
        print(browser.stdout, end='')
        preview_report = scratch / 'preview.json'
        with subprocess.Popen(
            [sys.executable, '-IB', __file__, '--preview-test', str(wheel),
             str(scratch / 'server.py'), str(preview_report)],
            stdout=subprocess.PIPE, text=True, env={**os.environ, 'PORT': '0'},
        ) as proc:
            try:
                port = int(proc.stdout.readline())
                for method, url, expected in [
                    ('GET', '/', 200), ('HEAD', '/index.html', 200),
                    ('GET', '/missing-fixture.txt', 404),
                ]:
                    with closing(HTTPConnection('127.0.0.1', port, timeout=4)) as conn:
                        conn.request(method, url)
                        resp = conn.getresponse()
                        body = resp.read()
                        assert resp.status == expected
                        assert resp.getheader('Cache-Control') == 'no-store'
                        if method == 'HEAD':
                            assert not body
                        elif expected == 200:
                            assert body == (scratch / 'index.html').read_bytes()
                assert proc.wait(timeout=6) == 0
            finally:
                if proc.poll() is None:
                    proc.terminate()
        metrics = json.loads(preview_report.read_text())
        assert len(metrics['files']) == 1 and metrics['meta']['branch_coverage']
        totals = metrics['totals']
        for kind, hit, total in [('lines', 'covered_lines', 'num_statements'),
                                 ('branches', 'covered_branches', 'num_branches')]:
            key = f'First-party browser app {kind}: '
            pairs = re.findall(rf'^{re.escape(key)}(\d+)/(\d+)', browser.stdout, re.M)
            assert len(pairs) == 1
            a, b = map(int, pairs[0])
            assert 0 <= a <= b and 0 <= totals[hit] <= totals[total]
            print(f'Preview {kind}: {totals[hit]}/{totals[total]}')
            print(f'All authored runtime {kind}: {a+totals[hit]}/{b+totals[total]} '
                  f'({100*(a+totals[hit])/(b+totals[total]):.2f}%)')


if __name__ == '__main__':
    if len(sys.argv) == 5 and sys.argv[1] == '--preview-test':
        preview_test(*map(Path, sys.argv[2:]))
    elif len(sys.argv) == 2:
        report_runtime(Path(sys.argv[1]).resolve(strict=True))
    else:
        raise SystemExit('Usage: python3 .github/coverage/full-runtime.py COVERAGE_WHEEL')
