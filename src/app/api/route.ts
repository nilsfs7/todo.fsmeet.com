const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>todo.fsmeet.com API</title>
<link rel="icon" href="/favicon.ico" />
<link rel="stylesheet" href="/api/swagger-ui/swagger-ui.css" />
<style>body{margin:0;background:#f6f7f9}.swagger-ui .topbar{display:none}</style>
</head>
<body>
<div id="swagger-ui"></div>
<script src="/api/swagger-ui/swagger-ui-bundle.js"></script>
<script src="/api/swagger-ui/swagger-init.js"></script>
</body>
</html>`;

export function GET() {
  return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
}
