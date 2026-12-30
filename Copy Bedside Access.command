#!/bin/zsh
cd "${0:A:h}" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
node -e 'const {ACCESS}=require("./.private/secrets.json");if(!ACCESS)process.exit(1);require("node:child_process").execFileSync("/usr/bin/pbcopy",{input:ACCESS})' || exit 1
echo "Bedside access key copied. Paste it into your private Bedside app."
