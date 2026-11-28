# h.ps1 - Gõ .\h để chạy local web server và tự động mở trình duyệt

$port = 5000

# Tự động tìm port khả dụng nếu port 5000 đang được dùng
while ($true) {
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
        $listener.Start()
        $listener.Stop()
        break
    } catch {
        $port++
    }
}

$url = "http://localhost:$port"

Write-Host ""
Write-Host "  =================================================" -ForegroundColor Cyan
Write-Host "    MyEnglishLib - Local Web Server                " -ForegroundColor Green
Write-Host "    Địa chỉ: $url                                  " -ForegroundColor Yellow
Write-Host "    Nhấn Ctrl + C trong terminal để dừng server    " -ForegroundColor DarkGray
Write-Host "  =================================================" -ForegroundColor Cyan
Write-Host ""

# Mở trình duyệt mặc định
Start-Process $url

# Khởi động HTTP Server phục vụ thư mục hiện tại
python -m http.server $port
