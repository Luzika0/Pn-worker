// Run with the VPN app off, on the same network as the test account.
// 36 STUN Binding requests over ONE native VLESS UDP or XUDP flow, spanning a
// 30-second lease. No media, mapped addresses or credentials are logged.
import {randomBytes} from "node:crypto";
import {pathToFileURL} from "node:url";

const total = 36;
const magic = 0x2112a442;
const host = Buffer.from("stun.cloudflare.com");
function header(uuid,xudp) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid ?? ""))
    throw Error("Set TEST_UUID to an active test UUID");
  const user = Buffer.from(uuid.replaceAll("-",""),"hex");
  if (xudp) return Buffer.concat([Buffer.of(0),user,Buffer.of(0,3)]);
  return Buffer.concat([Buffer.of(0),user,Buffer.of(0,2,3478>>8,3478&255,2,host.length),host]);
}

function xudpFrame(datagram,first) {
  if (!first) return Buffer.concat([Buffer.of(0,4,0,0,2,1),datagram]);
  const meta=Buffer.concat([Buffer.of(0,0,1,1,2,3478>>8,3478&255,2,host.length),host,Buffer.alloc(8)]);
  return Buffer.concat([Buffer.of(0,meta.length),meta,datagram]);
}

// Validate XOR-MAPPED-ADDRESS without retaining or printing the returned IP.
function hasMapping(packet) {
  let found=false;
  for (let p=20; p<packet.length;) {
    if (p+4>packet.length) return false;
    const type=packet.readUInt16BE(p), size=packet.readUInt16BE(p+2);
    if (p+4+size>packet.length) return false;
    if (type===0x0020 && ((size===8 && packet[p+5]===1) || (size===20 && packet[p+5]===2)))
      found=true;
    p+=4+Math.ceil(size/4)*4;
  }
  return found;
}

export async function checkCall(uuid, Socket = WebSocket, xudp = false) {
  const prefix = header(uuid,xudp);
  const ws = new Socket("wss://worker.kh-host.site/ws");
  ws.binaryType = "arraybuffer";
  const pending = new Map(), rtt = [];
  let sent = 0, buf = Buffer.alloc(0), started = false, timer, cutoff;
  let latestSent = -1;
  try {
    return await new Promise((resolve,reject)=>{
      const send = () => {
        const tx = randomBytes(12);
        const request = Buffer.concat([Buffer.from("0014000100002112a442","hex"),tx]);
        pending.set(tx.toString("hex"), {t:performance.now(),seq:sent});
        const payload=xudp ? xudpFrame(request,sent===0) : request;
        try { ws.send(sent === 0 ? Buffer.concat([prefix,payload]) : payload); }
        catch { reject(Error("WebSocket send failed")); return; }
        if (++sent < total) timer=setTimeout(send,1000);
        else timer=setTimeout(finish,3500);
      };
      function finish() {
        if (!rtt.length) return reject(Error("No valid STUN replies"));
        const sorted = [...rtt].sort((a,b)=>a-b);
        const percentile = n => Math.round(sorted[Math.ceil(n*sorted.length)-1]);
        resolve({received:rtt.length,sent,lastSeq:latestSent,medianMs:percentile(.5),p95Ms:percentile(.95)});
      }
      cutoff=setTimeout(()=>reject(Error("Timed out opening or testing the gateway")),50000);
      ws.onopen=send;
      ws.onerror=()=>reject(Error("WebSocket error"));
      ws.onclose=e=>reject(Error("Closed "+e.code+" after "+rtt.length+"/"+sent+" replies"));
      ws.onmessage=e=>{
        if (!(e.data instanceof ArrayBuffer) || buf.length+e.data.byteLength>65536)
          return reject(Error("Invalid response size"));
        buf=Buffer.concat([buf,Buffer.from(e.data)]);
        if (!started) {
          if (buf.length<2) return;
          if (buf[0]!==0) return reject(Error("Invalid VLESS version"));
          if (buf.length<2+buf[1]) return;
          buf=buf.subarray(2+buf[1]); started=true;
        }
        while (buf.length>=2) {
          let offset=0;
          if (xudp) {
            const size=buf.readUInt16BE();
            if (size!==12 && size!==24) return reject(Error("Unexpected XUDP metadata length"));
            offset=size+2;
            if (buf.length<offset+2) break;
            if (buf.readUInt16BE(2)!==0 || buf[4]!==2 || buf[5]!==1 || buf[6]!==2 ||
                buf.readUInt16BE(7)!==3478 || buf[9]!== (size===12?1:3))
              return reject(Error("Unexpected XUDP response"));
          }
          const length=buf.readUInt16BE(offset);
          if (length<20 || length>4096) return reject(Error("Invalid STUN frame size"));
          if (buf.length<offset+2+length) break;
          const packet=buf.subarray(offset+2,offset+2+length);
          buf=buf.subarray(offset+2+length);
          if (packet.readUInt16BE()!==0x0101 || packet.readUInt32BE(4)!==magic ||
              packet.readUInt16BE(2)!==length-20 || length%4 || !hasMapping(packet))
            return reject(Error("Invalid STUN Binding response"));
          const tx=packet.subarray(8,20).toString("hex");
          const info=pending.get(tx);
          if (!info) continue;
          pending.delete(tx);
          latestSent=Math.max(latestSent,info.seq);
          rtt.push(performance.now()-info.t);
          if (rtt.length===total) return finish();
        }
      };
    });
  } finally {
    clearTimeout(timer); clearTimeout(cutoff);
    ws.onopen=ws.onmessage=ws.onclose=ws.onerror=null;
    ws.close();
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const xudp=process.argv.includes("--xudp");
  const label=xudp?"XUDP STUN":"STUN";
  console.log("Checking",xudp?"XUDP":"UDP","3478 for 36 seconds over one VPN connection…");
  try {
    const result=await checkCall(process.env.TEST_UUID,WebSocket,xudp);
    const ok=result.received===total;
    console.log(label,ok?"PASS":"LOSS",result.received+"/"+result.sent,
      "median",result.medianMs+"ms","p95",result.p95Ms+"ms","last reply for probe",result.lastSeq+1);
    if(!ok)process.exitCode=1;
  } catch(error) {
    console.error(label,"FAIL",error.message);
    process.exitCode=1;
  }
}
