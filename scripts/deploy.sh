#!/bin/sh
# Publie le contenu de dist/ sur la branche gh-pages (GitHub Pages).
# La branche ne garde que la dernière version ; les fichiers du projet ne bougent pas.
set -e
cd "$(dirname "$0")/.."
export GIT_INDEX_FILE="$(git rev-parse --absolute-git-dir)/deploy-index"
rm -f "$GIT_INDEX_FILE"
git --work-tree=dist add -A -f .
commit=$(git commit-tree "$(git write-tree)" -m "Deploy $(git rev-parse --short HEAD)")
rm -f "$GIT_INDEX_FILE"
git push --force origin "$commit:refs/heads/gh-pages"
