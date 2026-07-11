#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
本地静态文件 + 实时时间接口服务
启动时从 20000 开始自动寻找可用端口
访问 http://127.0.0.1:<port>/ 查看页面
访问 http://127.0.0.1:<port>/api/time 获取 JSON 时间
"""

import http.server
import json
import os
import socket
import socketserver
from datetime import datetime

BASE_PORT = 20000


class TimeHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if self.path == "/api/time":
            now = datetime.now()
            data = {
                "hour": now.hour,
                "minute": now.minute,
                "second": now.second,
                "time": now.strftime("%H:%M:%S"),
                "timestamp": now.timestamp(),
            }
            body = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        return super().do_GET()


def find_free_port(start=BASE_PORT, end=65535):
    """从 start 开始顺序查找可用的 TCP 端口。"""
    for port in range(start, end + 1):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("", port))
            except OSError:
                continue
            else:
                return port
    raise RuntimeError(f"在 {start}~{end} 范围内未找到可用端口")


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    port = find_free_port()
    with socketserver.TCPServer(("", port), TimeHandler) as httpd:
        print(f"Serving at http://127.0.0.1:{port}/")
        print(f"Time API: http://127.0.0.1:{port}/api/time")
        httpd.serve_forever()
