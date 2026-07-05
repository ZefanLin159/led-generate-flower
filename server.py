#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
本地静态文件 + 实时时间接口服务
访问 http://127.0.0.1:20080/ 查看页面
访问 http://127.0.0.1:20080/api/time 获取 JSON 时间
"""

import http.server
import json
import os
import socketserver
from datetime import datetime

PORT = 20080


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


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    with socketserver.TCPServer(("", PORT), TimeHandler) as httpd:
        print(f"Serving at http://127.0.0.1:{PORT}/")
        print(f"Time API: http://127.0.0.1:{PORT}/api/time")
        httpd.serve_forever()
