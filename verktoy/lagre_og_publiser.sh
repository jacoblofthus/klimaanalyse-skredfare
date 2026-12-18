#!/usr/bin/env bash
# Committer endringer i en datamappe og pusher til main. Ber deretter GitHub Pages om å bygge siden på nytt,
# fordi push fra GITHUB_TOKEN ikke alltid starter en ny Pages-bygging.
# Bruk: verktoy/lagre_og_publiser.sh MAPPE "MELDING"
set -euo pipefail
MAPPE="$1"; MELDING="$2"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -- "$MAPPE"
if git diff --cached --quiet; then echo "Ingen endringer i $MAPPE."; exit 0; fi
git commit -m "$MELDING"
for i in 1 2 3 4; do
  if git push origin HEAD:main; then break; fi
  [ "$i" = 4 ] && exit 1
  sleep $((i * 5)); git pull --rebase origin main
done
gh api -X POST "repos/$GITHUB_REPOSITORY/pages/builds" >/dev/null && echo "Pages-bygging bestilt." || echo "Kunne ikke bestille Pages-bygging (siden bygges likevel ved neste push)."
