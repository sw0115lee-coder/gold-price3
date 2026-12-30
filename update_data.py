# -*- coding: utf-8 -*-
"""
data.json 생성 (GitHub Actions가 매시간 실행, 표준 라이브러리만 사용)
- 금: COMEX 선물 GC=F (USD/oz), 동: HG=F × 2204.62 (USD/톤) - Yahoo Finance
- 은: 상하이금거래소(SGE) Ag(T+D) (위안/kg) - 일별 종가: sge.com.cn, 현재가: Sina
- 월평균은 2025-01 ~ 지난달. 조회에 실패한 항목은 기존 data.json 값을 유지
"""
import json, os, sys
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen

try:  # 사내 PC에서 실행할 때만 필요
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data.json")
START = "2025-01"
LB_PER_TONNE = 2204.62
KST = timezone(timedelta(hours=9))
METALS = ("gold", "silver", "copper")

def get(url, headers=None, data=None, encoding="utf-8"):
    req = Request(url, data=data, headers={"User-Agent": "Mozilla/5.0", **(headers or {})})
    with urlopen(req, timeout=30) as r:
        return r.read().decode(encoding)

def yahoo_daily(sym, factor=1):
    start = int(datetime.strptime(START, "%Y-%m").replace(tzinfo=timezone.utc).timestamp())
    end = int(datetime.now().timestamp())
    d = json.loads(get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?interval=1d&period1={start}&period2={end}"))
    r = d["chart"]["result"][0]
    return [(datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d"), c * factor)
            for ts, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]) if c is not None]

def sge_daily():
    d = json.loads(get("https://www.sge.com.cn/graph/Dailyhq", data=b"instid=Ag%28T%2BD%29",
                       headers={"Referer": "https://www.sge.com.cn/sjzx/mrhq"}))
    return [(r[0], float(r[2])) for r in d["time"]]  # [날짜, 시가, 종가, 저가, 고가]

def sina_silver():
    q = get("https://hq.sinajs.cn/list=gds_AGTD", encoding="gbk",
            headers={"Referer": "https://finance.sina.com.cn"}).split('"')[1].split(",")
    if float(q[0]) <= 0:
        raise ValueError("현재가 없음")
    return {"price": round(float(q[0])), "at": f"{q[12]} {q[6][:5]}"}

def monthly_avg(daily, this_month, digits):
    days = {}
    for day, close in daily:
        if START <= day[:7] < this_month:
            days.setdefault(day[:7], []).append(close)
    return {m: round(sum(v) / len(v), digits) for m, v in days.items()}

def build(old, this_month):
    """기존 data.json 내용(old)에 새로 조회한 값을 덮어쓴 결과와 실패 목록을 반환"""
    avg = {k: {r["m"]: r[k] for r in old.get("months", []) if r.get(k) is not None} for k in METALS}
    latest = dict(old.get("latest", {}))
    failed = []
    sources = {"gold": (lambda: yahoo_daily("GC=F"), 2),
               "silver": (sge_daily, None),
               "copper": (lambda: yahoo_daily("HG=F", LB_PER_TONNE), None)}
    for k, (fetch, digits) in sources.items():
        try:
            daily = fetch()
            avg[k].update(monthly_avg(daily, this_month, digits))
            latest[k] = {"price": round(daily[-1][1], digits), "at": daily[-1][0]}
        except Exception as e:
            failed.append(f"{k}: {type(e).__name__}: {e}")
    try:
        latest["silver"] = sina_silver()
    except Exception as e:
        failed.append(f"silver 현재가: {type(e).__name__}: {e}")
    months = [{"m": m, **{k: avg[k].get(m) for k in METALS}} for m in sorted(set().union(*avg.values()))]
    return {"months": months, "latest": latest}, failed

def main():
    old = {}
    if os.path.exists(OUT):
        with open(OUT, encoding="utf-8") as f:
            old = json.load(f)
    new, failed = build(old, datetime.now(KST).strftime("%Y-%m"))
    for msg in failed:
        print(f"::warning::조회 실패 {msg}")
    if new != {k: old.get(k) for k in new}:
        new["updated"] = datetime.now(KST).isoformat(timespec="seconds")
        with open(OUT, "w", encoding="utf-8", newline="\n") as f:
            json.dump(new, f, ensure_ascii=False, indent=1)
        print("data.json 갱신:", new["months"][-1]["m"], new["latest"])
    else:
        print("변경 없음")
    return 1 if len(failed) == 4 else 0

if __name__ == "__main__":
    sys.exit(main())
