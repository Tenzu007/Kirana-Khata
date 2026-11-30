#!/bin/bash
DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$DIR"

# Ensure local server is running on 3300
if ! lsof -i :3300 > /dev/null 2>&1; then
  python3 -m http.server 3300 &
  sleep 1
fi

# Always open in Google Chrome
open -a "Google Chrome" "http://localhost:3300"
