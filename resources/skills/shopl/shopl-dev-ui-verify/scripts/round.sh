#!/bin/bash
# usage: round.sh <지표 폴더> <목적>   (ego-browser 스크립트는 stdin으로 전달)
set -u
[ $# -ge 2 ] || { echo "사용법: round.sh <지표 폴더> <목적> (스크립트는 stdin)" >&2; exit 2; }
dir=$1; purpose=$2; tsv="$dir/rounds.tsv"; mkdir -p "$dir"
n=$(( $( { [ -s "$tsv" ] && wc -l < "$tsv"; } | tr -d ' ' ) + 1 ))
start=$(date +%s); log="$dir/round-$n.log"
ego-browser nodejs > "$log" 2>&1; code=$?
printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$n" "$purpose" "$code" "$(( $(date +%s) - start ))" "$(wc -c < "$log" | tr -d ' ')" "$(grep -c '\.png' "$log")" >> "$tsv"
cat "$log"; exit $code
