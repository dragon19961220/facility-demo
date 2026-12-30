"""把報修表 Excel 轉成 repairs.json，有變動才上傳。只讀 Excel，不會改它。
用法：python sync.py 設定檔.json            檢查並上傳
      python sync.py 設定檔.json --check    只檢查能不能讀取和上傳
      python sync.py --out 檔案.json Excel檔  只轉檔，不上傳
設定檔：{"xlsx": "同步到電腦的 Excel", "repo": "data 分支的資料夾"}"""
import datetime as dt, json, os, shutil, subprocess, sys, tempfile, warnings
import openpyxl

COLS = {'no': 'Id', 'at': '完成時間', 'date': '請修的日期', 'who': '請修人名字', 'site': '物品所在館別', 'place': '物品所在的位置', 'item': '請修物品名稱', 'desc': '原因', 'fixer': '承修者', 'state': '修繕進度', 'how': '處理方式', 'plan': '預計修繕日', 'kind': '修繕類別'}
SITES = {'西屯館', '北屯館', '總部', '波淘'}

def read(path):
    warnings.simplefilter('ignore')
    with tempfile.TemporaryDirectory() as t:  # 先複製一份再讀，不佔用原檔
        f = shutil.copy(path, os.path.join(t, 'a.xlsx')); wb = openpyxl.load_workbook(f, data_only=True, read_only=True)
        data = list(wb['維修表單'].iter_rows(values_only=True)); wb.close()
    head = [str(h or '').strip() for h in data[0]]; at = {}
    for k, name in COLS.items():
        hit = [i for i, h in enumerate(head) if (h == name if k in ('no', 'at') else h.startswith(name))]
        if len(hit) != 1: raise SystemExit(f'找不到欄位「{name}」，沒有上傳')
        at[k] = hit[0]
    rows, skipped = [], 0
    for r in data[1:]:
        if not any(v not in (None, '') for v in r): continue
        v = {k: r[i] if i < len(r) else None for k, i in at.items()}
        text = lambda k: '' if v[k] is None else str(v[k]).strip()
        date = lambda k: v[k].strftime('%Y-%m-%d') if isinstance(v[k], dt.datetime) else ''
        row = {k: text(k) for k in ('who', 'site', 'place', 'item', 'desc', 'fixer', 'state', 'how', 'kind')}
        row['date'] = date('date') or date('at'); row['plan'] = date('plan')
        if isinstance(v['no'], (int, float)): row['no'] = int(v['no'])
        if isinstance(v['at'], dt.datetime): row['at'] = v['at'].strftime('%Y-%m-%dT%H:%M:%S+08:00')
        if not row['date'] or row['site'] not in SITES: skipped += 1; continue
        rows.append(row)
    return rows, skipped

def dump(rows, path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    out = {'at': dt.datetime.now().strftime('%Y-%m-%dT%H:%M:%S+08:00'), 'rows': rows}
    with open(path, 'w', encoding='utf-8', newline='\n') as f: json.dump(out, f, ensure_ascii=False, indent=0)

def git(repo, *a):
    r = subprocess.run(['git', '-C', repo, *a], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=90, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'}, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if r.returncode: raise SystemExit(f'git {a[0]} 失敗：{r.stderr.strip()[:300]}')
    return r.stdout.strip()

def main():
    if sys.argv[1] == '--out':
        rows, skipped = read(sys.argv[3]); dump(rows, sys.argv[2]); return f'{len(rows)} 筆，略過 {skipped} 筆'
    cfg = json.load(open(sys.argv[1], encoding='utf-8')); target = os.path.join(cfg['repo'], 'repairs.json')
    if '--check' in sys.argv: git(cfg['repo'], 'push', '--dry-run', 'origin', 'data'); return f"檢查正常，可以上傳；讀到 {len(read(cfg['xlsx'])[0])} 筆"
    rows, skipped = read(cfg['xlsx'])
    old = json.load(open(target, encoding='utf-8'))['rows'] if os.path.exists(target) else []
    # 突然少很多列，多半是檔案存到一半或被篩掉，不要蓋掉網站上的資料
    if len(rows) < len(old) * 0.9: raise SystemExit(f'筆數從 {len(old)} 變成 {len(rows)}，少太多，沒有上傳，請檢查 Excel')
    if rows != old: dump(rows, target)
    # 上次中斷、沒存好或沒傳出去的，這次補上
    if git(cfg['repo'], 'status', '--porcelain', 'repairs.json'): git(cfg['repo'], 'add', 'repairs.json'); git(cfg['repo'], 'commit', '-q', '-m', f'報修表更新，共 {len(rows)} 筆')
    if git(cfg['repo'], 'rev-list', '--count', 'origin/data..data') == '0': return f'沒有變動，{len(rows)} 筆，略過 {skipped} 筆'
    git(cfg['repo'], 'push', '-q', 'origin', 'data'); return f'已上傳，{len(rows)} 筆，略過 {skipped} 筆'

if __name__ == '__main__':
    log = None if sys.argv[1] == '--out' else os.path.join(os.path.dirname(os.path.abspath(sys.argv[1])), 'sync.log'); code = 0
    try: msg = main()
    except SystemExit as e: msg, code = f'失敗：{e}', 1
    except Exception as e: msg, code = f'失敗：{type(e).__name__} {e}', 1
    if log:
        old = open(log, encoding='utf-8').read().splitlines()[-500:] if os.path.exists(log) else []
        open(log, 'w', encoding='utf-8').write('\n'.join([*old, f'{dt.datetime.now():%Y-%m-%d %H:%M} {msg}']) + '\n')
    if sys.stdout: sys.stdout.reconfigure(encoding='utf-8'); print(msg)
    sys.exit(code)
