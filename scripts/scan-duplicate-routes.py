#!/usr/bin/env python3
"""Scan a NestJS backend for duplicate METHOD+path registrations and guard mismatches.

Usage: python3 scan-duplicate-routes.py /path/to/backend

Prints every method+path registered more than once, with the controllers/handlers
that own it and their @RequirePermission decorators. A duplicate where the guards
differ is a silent bypass: Nest serves whichever controller was registered first.
"""
import re, sys, glob, os, json
from collections import defaultdict

root = sys.argv[1] if len(sys.argv) > 1 else "."
os.chdir(root)

def norm(p):
    p = re.sub(r"\{[^}]+\}", "{}", p)
    p = re.sub(r":([A-Za-z_]\w*)", "{}", p)
    return p.rstrip("/") or "/"

routes = []
for f in sorted(glob.glob("src/**/*.controller.ts", recursive=True)):
    lines = open(f, encoding="utf-8", errors="replace").read().split("\n")
    # map each class to its @Controller prefix
    classes = []  # (line_index, class_name, prefix)
    pending_prefix = None
    for i, l in enumerate(lines):
        m = re.match(r'\s*@Controller\(([^)]*)\)', l)
        if m:
            pending_prefix = m.group(1).strip().strip('"').strip("'")
        c = re.match(r"\s*export class (\w+)", l)
        if c:
            classes.append((i, c.group(1), pending_prefix or ""))
            pending_prefix = None
    def prefix_for(idx):
        p = ""
        for (li, name, pre) in classes:
            if li <= idx:
                p = pre
        return p
    for i, l in enumerate(lines):
        m = re.match(r'\s*@(Get|Post|Put|Patch|Delete)\(([^)]*)\)', l)
        if not m:
            continue
        route = m.group(2).strip().strip('"').strip("'")
        decs = [l.strip()]
        j = i - 1
        while j >= 0:
            s = lines[j].strip()
            if s.startswith("@"):
                decs.append(s); j -= 1
            elif s == "" or s.startswith("//") or s.startswith("*") or s.startswith("/*"):
                j -= 1
            else:
                break
        k = i + 1
        while k < len(lines):
            s = lines[k].strip()
            if s.startswith("@"):
                decs.append(s); k += 1
            elif s == "" or s.startswith("//") or s.startswith("*") or s.startswith("/*"):
                k += 1
            else:
                break
        perms = []
        for d in decs:
            pm = re.search(r"@RequirePermission\(([^)]*)\)", d)
            if pm:
                perms += [x.strip().strip('"').strip("'") for x in pm.group(1).split(",") if x.strip()]
        name = ""
        for n in range(k, min(k + 20, len(lines))):
            mm = re.match(r"\s*(?:public |private |async )*(\w+)\s*\(", lines[n])
            if mm and not lines[n].strip().startswith("@"):
                name = mm.group(1); break
        pre = prefix_for(i)
        full = "/" + "/".join(x for x in [pre, route] if x)
        cls = [c for (li, c, _) in classes if li <= i]
        routes.append({
            "file": f, "class": cls[-1] if cls else "?", "method": m.group(1).upper(),
            "path": full, "npath": norm(full), "handler": name, "perms": perms,
        })

d = defaultdict(list)
for r in routes:
    d[(r["method"], r["npath"])].append(r)

dups = {k: v for k, v in d.items() if len(v) > 1}
conflicts = {k: v for k, v in dups.items() if len({tuple(x["perms"]) for x in v}) > 1}

print(f"routes parsed: {len(routes)}")
print(f"duplicate method+path: {len(dups)}")
print(f"  with differing guards (silent bypass risk): {len(conflicts)}\n")

for k, v in sorted(dups.items()):
    flag = "  <-- GUARD CONFLICT" if k in conflicts else ""
    print(f"{k[0]:6s} {k[1]}{flag}")
    for x in v:
        print(f"    {x['file']:52s} {x['class']:32s} {x['handler']:22s} perms={x['perms']}")

json.dump({"duplicates": {f"{k[0]} {k[1]}": v for k, v in dups.items()}},
          open("/tmp/duplicate-routes.json", "w"), ensure_ascii=False, indent=1)

if "--fail-on-conflict" in sys.argv and conflicts:
    print(f"\nFAIL: {len(conflicts)} duplicate route(s) with differing guards", file=sys.stderr)
    sys.exit(1)
