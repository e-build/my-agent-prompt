#!/bin/bash
# usage: round.sh <지표 폴더> <목적> [단계]   (ego-browser 스크립트는 stdin으로 전달)
# 단계: env|before|impl|after|report|handoff|other. 열은 번호·목적·종료코드·초·출력바이트·캡처수·단계 순이다.
set -u
[ $# -ge 2 ] || { echo "사용법: round.sh <지표 폴더> <목적> [단계] (스크립트는 stdin)" >&2; exit 2; }
dir=$1; purpose=$2; stage=${3:-other}; tsv="$dir/rounds.tsv"
case "$stage" in env|before|impl|after|report|handoff|other) ;; *) echo "단계는 env|before|impl|after|report|handoff|other 중 하나입니다." >&2; exit 2;; esac
mkdir -p "$dir"
n=$(( $( { [ -s "$tsv" ] && wc -l < "$tsv"; } | tr -d ' ' ) + 1 ))
start=$(date +%s); log="$dir/round-$n.log"
ego-browser nodejs > "$log" 2>&1; code=$?
printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$n" "$purpose" "$code" "$(( $(date +%s) - start ))" "$(wc -c < "$log" | tr -d ' ')" "$(grep -c '^CAPTURED ' "$log")" "$stage" >> "$tsv"
cat "$log"; exit $code
