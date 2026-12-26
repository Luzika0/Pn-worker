// Run from the device/network allowed by the trial. No database mutations here.
// The Worker meters this traffic normally and can bind an unused trial to this IP.
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

export async function checkGateway(uuid, Socket = WebSocket) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid ?? "")) {
    throw Error("Set TEST_UUID to a valid active test account UUID");
  }
  const key = Buffer.from(uuid.replaceAll("-", ""), "hex");
  const id = randomBytes(2);
  const dns = Buffer.concat([id, Buffer.from("01000001000000000000076578616d706c6503636f6d0000010001", "hex")]);
  const host = Buffer.from("www.google.com");
  async function run(udp) {
    const command = udp
      ? Buffer.concat([Buffer.from([2,0,53,1,8,8,8,8,0,dns.length]), dns])
      : Buffer.concat([Buffer.from([1,0,80,2,host.length]), host,
        Buffer.from("GET / HTTP/1.1\r\nHost: www.google.com\r\nConnection: close\r\n\r\n")]);
    const frame = Buffer.concat([Buffer.from([0]), key, Buffer.from([0]), command]);
    const start = performance.now();
    let opened, accepted;
    const socket = new Socket("wss://worker.kh-host.site/ws");
    socket.binaryType = "arraybuffer";
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        let data = Buffer.alloc(0);
        timer = setTimeout(() => reject(Error("timeout")), 35000);
        socket.onopen = () => {
          opened=performance.now();
          socket.send(frame);
        };
        const result = summary => resolve(summary+
          " | WebSocket "+Math.round(opened-start)+"ms"+
          " | VLESS "+Math.round(accepted-opened)+"ms"+
          " | response "+Math.round(performance.now()-accepted)+"ms");
        socket.onerror = () => reject(Error("WebSocket error"));
        socket.onclose = event => reject(Error("closed " + event.code));
        socket.onmessage = event => {
          if (!(event.data instanceof ArrayBuffer)) return reject(Error("expected binary response"));
          data = Buffer.concat([data, Buffer.from(event.data)]);
          if (data.length > 1048576) return reject(Error("oversized response"));
          if (data.length < 2) return;
          if (data[0] !== 0) return reject(Error("invalid VLESS response"));
          if (data.length < 2 + data[1]) return;
          accepted ??= performance.now();
          const body = data.subarray(2 + data[1]);
          if (!udp) {
            if (body.length < 12) return;
            const status = /^HTTP\/1\.[01] [1-5]\d\d/.exec(body.toString("ascii",0,12));
            return status ? result(status[0]) : reject(Error("invalid HTTP response"));
          }
          if (body.length < 2) return;
          const length = body.readUInt16BE(0);
          if (length < 12) return reject(Error("short DNS response"));
          if (body.length < 2 + length) return;
          const answer = body.subarray(2, 2 + length);
          if (!answer.subarray(0,2).equals(id) || !(answer[2] & 128)) return reject(Error("invalid DNS reply"));
          if ((answer[3] & 15) || !answer.readUInt16BE(6)) return reject(Error("DNS reply without successful answers"));
          result("DNS answers " + answer.readUInt16BE(6));
        };
      });
    } finally {
      clearTimeout(timer);
      socket.close();
    }
  }
  let passed = true;
  for (const udp of [false,true]) {
    const name = udp ? "UDP" : "TCP";
    try { console.log(name, "PASS", await run(udp)); }
    catch(error) { console.error(name, "FAIL", error.message); passed = false; }
  }
  return passed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!await checkGateway(process.env.TEST_UUID)) process.exitCode = 1;
}
