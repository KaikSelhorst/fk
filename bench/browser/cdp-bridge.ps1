# stdio <-> DevTools WebSocket bridge, running on the Windows side.
# Lets the driver in WSL control Edge without exposing the debugging port
# on the network: Edge listens only on 127.0.0.1 and this bridge connects locally.
# Protocol: one JSON message per line, in both directions.
param([Parameter(Mandatory = $true)][string]$Url)
$ErrorActionPreference = 'Stop'

$enc = New-Object System.Text.UTF8Encoding($false)
$ct = [Threading.CancellationToken]::None
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ws.ConnectAsync([Uri]$Url, $ct).Wait()

$reader = New-Object IO.StreamReader([Console]::OpenStandardInput(), $enc)
$out = New-Object IO.StreamWriter([Console]::OpenStandardOutput(), $enc)
$out.AutoFlush = $true
$out.WriteLine('{"bridge":"ready"}')

$buf = New-Object byte[] 1048576
$seg = [ArraySegment[byte]]::new($buf)
$ms = New-Object IO.MemoryStream

$lineTask = $reader.ReadLineAsync()
$recvTask = $ws.ReceiveAsync($seg, $ct)
while ($true) {
  $i = [Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]@($lineTask, $recvTask))
  if ($i -eq 0) {
    $line = $lineTask.Result
    if ($null -eq $line) { break }
    $bytes = $enc.GetBytes($line)
    $ws.SendAsync([ArraySegment[byte]]::new($bytes), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).Wait()
    $lineTask = $reader.ReadLineAsync()
  } else {
    $r = $recvTask.Result
    if ($r.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { break }
    $ms.Write($buf, 0, $r.Count)
    if ($r.EndOfMessage) {
      $out.WriteLine($enc.GetString($ms.ToArray()))
      $ms.SetLength(0)
    }
    $recvTask = $ws.ReceiveAsync($seg, $ct)
  }
}
