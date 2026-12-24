#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 5 ]]; then
  echo "Usage: set-gate.sh <context> <success|failure> <pr> <reviewed-sha> <note>"
  exit 1
fi

context=$1
state=$2
pr=$3
expected_sha=$4
note=$5

[[ $context == "architect-review" || $context == "qa-gate" ]]
[[ $state == "success" || $state == "failure" ]]

head_sha=$(gh pr view "$pr" --json headRefOid --jq .headRefOid)
if [[ $head_sha != "$expected_sha" ]]; then
  echo "Head SHA changed. Review again: $head_sha"
  exit 1
fi

repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
gh api --method POST "repos/$repo/statuses/$head_sha" \
  -f state="$state" -f context="$context" -f description="$note"
