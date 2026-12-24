import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const pages = new Map([
  ["/", ["text/html", readFileSync("tests/fixtures/index.html")]],
  ["/worker.js", ["text/javascript", readFileSync("tests/fixtures/worker.js")]],
  ["/sample.txt", ["text/plain", "Harmless local fixture"]]
]);
createServer((request,response) => {
  const host = request.headers.host;
  if (!["watch.localhost:8787","player.localhost:8787"].includes(host)) return response.writeHead(403).end();
  const path = request.url.split("?")[0];
  if (path === "/redirect") return response.writeHead(302,{location:"http://player.localhost:8787/?child"}).end();
  const page = pages.get(path);
  if (!page) return response.writeHead(404).end();
  response.writeHead(200,{"Content-Type":page[0]}).end(page[1]);
}).listen(8787,"127.0.0.1");
