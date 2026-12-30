#!/bin/zsh
cd "${0:A:h}" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if curl --silent --fail http://127.0.0.1:8743/setup >/dev/null; then
  open http://127.0.0.1:8743/setup
  exit
fi
(sleep 1; open http://127.0.0.1:8743/setup) &
exec node setup.js
