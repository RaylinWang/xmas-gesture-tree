#!/bin/bash
# 双击运行：在本机启动一个小服务器，并用默认浏览器打开圣诞手势树。
cd "$(dirname "$0")" || exit 1
PORT=8765
while lsof -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT + 1)); done
URL="http://localhost:$PORT"
echo ""
echo "  圣诞手势树已启动：$URL"
echo "  推荐用 Chrome 打开。用完关掉这个窗口即可停止。"
echo ""
( sleep 1; open "$URL" ) &
exec python3 -m http.server "$PORT" --bind 127.0.0.1