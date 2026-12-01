#!/usr/bin/env bash
# Compare two row-fingerprint.sh outputs: counts inserted / changed / deleted
# rows per table. Exit 1 if any existing row was changed or deleted.
#   scripts/record-v2/row-fingerprint-diff.sh before.txt after.txt
set -euo pipefail
awk -F'|' '
  NR==FNR { before[$1"|"$2]=$3; next }
  { k=$1"|"$2; if (!(k in before)) ins[$1]++; else if (before[k]!=$3) chg[$1]++; seen[k]=1 }
  END {
    for (k in before) if (!(k in seen)) { split(k,a,"|"); del[a[1]]++ }
    bad=0
    for (t in ins) printf "inserted  %-55s %d\n", t, ins[t]
    for (t in chg) { printf "CHANGED   %-55s %d\n", t, chg[t]; bad=1 }
    for (t in del) { printf "DELETED   %-55s %d\n", t, del[t]; bad=1 }
    printf "existing rows checked: %d; changed or deleted: %s\n", length(before), bad ? "YES" : "0"
    exit bad
  }' "$1" "$2"
