#!/bin/bash
# usage: mark.sh <실행 폴더> <env|before|impl|after|report|wait|done>
# 단계가 시작되는 시각을 marks.tsv에 남긴다. 첫 env는 start, done은 end 파일도 만든다.
set -u
[ $# -eq 2 ] || { echo "사용법: mark.sh <실행 폴더> <단계>" >&2; exit 2; }
run=$1; label=$2
case "$label" in env|before|impl|after|report|wait|done) ;; *) echo "단계는 env|before|impl|after|report|wait|done 중 하나입니다." >&2; exit 2;; esac
[ -d "$run" ] || { echo "실행 폴더가 없습니다: $run" >&2; exit 2; }
now=$(date +%s)
printf '%s\t%s\n' "$now" "$label" >> "$run/marks.tsv"
[ -e "$run/start" ] || echo "$now" > "$run/start"
[ "$label" = done ] && echo "$now" > "$run/end"
exit 0
