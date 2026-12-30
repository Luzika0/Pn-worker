// Store only public installation links here. Private VLESS profiles stay in the
// signed-in page and are handed to an app only by an explicit user action.
const clients = [
  {id:"happ", name:"Happ", platforms:"iOS · Android · Desktop", downloads:[["Happ","https://www.happ.su/main"]]},
  {id:"v2box", name:"V2Box", platforms:"iOS · Android", downloads:[
    ["App Store","https://apps.apple.com/app/id6446814690"],
    ["Google Play","https://play.google.com/store/apps/details?id=dev.hexasoftware.v2box"]]},
  {id:"v2boxpro", name:"V2Box Pro", platforms:"iOS · iPadOS", downloads:[["App Store","https://apps.apple.com/app/id6756966178"]]},
  {id:"shadowrocket", name:"Shadowrocket", platforms:"iOS · iPadOS", downloads:[["App Store","https://apps.apple.com/app/id932747118"]]},
  {id:"v2rayng", name:"v2rayNG", platforms:"Android", downloads:[["GitHub","https://github.com/2dust/v2rayNG/releases"]]},
  {id:"v2rayn", name:"v2rayN", platforms:"Windows · macOS · Linux", downloads:[["GitHub","https://github.com/2dust/v2rayN/releases"]]},
  {id:"netmod", name:"NetMod", platforms:"Android · Windows", downloads:[
    ["Google Play","https://play.google.com/store/apps/details?id=com.netmod.syna"],
    ["Windows","https://sourceforge.net/projects/netmodhttp/"]]}
] as const;

export const clientStyles=`
#portalRouting input{display:block;width:100%;min-width:0;box-sizing:border-box;font-size:16px;padding:10px;margin-bottom:8px}
#task .appPicker{display:grid;gap:6px;min-width:0}
.appPicker label{font-weight:750;color:#395861;font-size:14px}
#vpnApp{width:100%;min-width:0;min-height:48px;padding:10px 12px;font:inherit;font-weight:750;font-size:16px;
 background:#f5ffff;color:#10343c;border:1px solid #a4cdce;border-radius:12px}
#vpnApp:focus-visible{outline:3px solid #a14f00;outline-offset:2px}
.appMeta{display:flex;align-items:center;justify-content:space-between;gap:2px 12px;flex-wrap:wrap}
.appMeta small{font-weight:600}
.appMeta div{display:flex;gap:0 14px;align-items:center;flex-wrap:wrap}
.appMeta a{display:inline-flex;align-items:center;min-height:36px;color:#00665f;font-size:14px}
.appMeta a:hover{text-decoration:underline}
#appHelp{font-size:14px;line-height:1.6}
#appHelp ol{margin:4px 0 0}
#appHelp summary,#privateConfig summary{font-size:15px}
#task .connectTip{font-size:14px;color:#265b64;background:#ecf9fa;border-radius:10px;padding:11px 13px}
#task .openClient{width:100%;font-weight:750}
#task #actions button{min-width:0}
@media(max-width:360px){.appMeta div{gap:0 9px}.appMeta a{font-size:13px}}
`;

export const launchClientScript=String.raw`
function launchClient(id,link){
  if(id==="happ")location.assign("happ://add/"+link);
  if(id==="v2box")location.assign("v2box://install-config?url="+encodeURIComponent(link));
  if(id==="v2rayng"){
    // v2rayNG decodes the query twice, then accepts Base64 or text profiles.
    // Base64url preserves the WS path, percent escapes and UTF-8 name across both decoders.
    const encoded=btoa(String.fromCharCode(...new TextEncoder().encode(link)))
      .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
    location.assign("v2rayng://install-config?url="+encoded);
  }
}
`;

export const clientScript=String.raw`
const vpnApps=${JSON.stringify(clients)};
// The only permitted exception is the production portal. Never derive a
// routing rule from a profile, a URL parameter or an arbitrary Host header.
function portalRoutingHelp(app){
  const host="worker.kh-host.site";
  if(location.protocol!=="https:"||location.hostname!==host)return null;
  const rocket=app.id==="shadowrocket",xray=app.id==="v2rayng"||app.id==="v2rayn";
  const rule=rocket?"DOMAIN,"+host+",DIRECT":xray?"full:"+host:host;
  const box=element("details"),value=element("input");
  box.id="portalRouting";
  value.readOnly=true;value.value=rule;value.dir="ltr";
  value.setAttribute("aria-label",t("Portal routing entry","ការកំណត់ផ្លូវគេហទំព័រ"));
  value.onclick=()=>value.select();
  const copy=element("button",t("Copy entry","ចម្លងការកំណត់"),"soft");
  copy.type="button";
  const status=element("small");status.setAttribute("role","status");
  copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(rule);status.textContent=t("Copied. Apply it in your app.","បានចម្លង។ សូមដាក់ក្នុងកម្មវិធី។")}
    catch{value.focus();value.select();status.textContent=t("Copy the selected text.","សូមចម្លងអត្ថបទដែលបានជ្រើស។")}
  };
  box.append(element("summary",t("Cannot open this site with VPN?","មិនអាចបើកគេហទំព័រនេះពេលប្រើ VPN?")),
    element("p",t("Optional. Direct access sends this site outside the VPN. This site will see your network’s public IP.",
      "ជាជម្រើស។ ការភ្ជាប់ផ្ទាល់មិនឆ្លងកាត់ VPN ទេ ហើយគេហទំព័រនេះនឹងឃើញ IP សាធារណៈរបស់អ្នក។")),
    element("p",rocket?t("Add this line to the active configuration’s [Rule] section above the general proxy rule. Use rule-based routing.",
      "បន្ថែមបន្ទាត់នេះក្នុង [Rule] ខាងលើច្បាប់ប្រូកស៊ីទូទៅ ហើយប្រើរបៀបតាមច្បាប់។"):
      xray?t("In Xray routing, add this exact domain to a Direct rule above the general proxy rule.",
      "ក្នុង Xray បន្ថែមដែននេះក្នុងច្បាប់ Direct ខាងលើច្បាប់ប្រូកស៊ីទូទៅ។"):
      t("If your app supports exact domain rules, set only this hostname to Direct. Otherwise leave your profile unchanged.",
      "បើកម្មវិធីគាំទ្រច្បាប់ឈ្មោះដែនជាក់លាក់ សូមដាក់តែដែននេះជា Direct។ បើមិនគាំទ្រ សូមរក្សាការកំណត់ដើម។")),
    value,copy,status,element("p",t("Save and test this site. Remove the entry to undo. Keep your VPN link unchanged.",
      "រក្សាទុក ហើយសាកល្បងបើកគេហទំព័រនេះ។ លុបច្បាប់នេះដើម្បីត្រឡប់ដូចដើម។ កុំប្ដូរតំណ VPN។")));
  return box;
}
function initialApp(){
  let saved;
  try{saved=localStorage.getItem("pn-vpn-app")}catch{}
  if(vpnApps.some(a=>a.id===saved))return saved;
  const agent=navigator.userAgent;
  if(/Android/i.test(agent))return "v2rayng";
  if(/iPhone|iPad|iPod/i.test(agent)||(/Macintosh/i.test(agent)&&navigator.maxTouchPoints>1))return "happ";
  if(/Windows|Macintosh|Linux/i.test(agent))return "v2rayn";
  return "happ";
}
let preferredApp=initialApp();

function instructions(id){
  const connect=t("Select PN-CAM, connect and allow the VPN configuration if asked.","ជ្រើស PN-CAM រួចភ្ជាប់ និងអនុញ្ញាតការកំណត់ VPN បើមានសំណើ។");
  switch(id){
    case "happ":return [
      t("Tap Open in Happ. If PN-CAM appears, skip to the last step.","ចុច បើកក្នុង Happ។ បើឃើញ PN-CAM សូមទៅជំហានចុងក្រោយ។"),
      t("Otherwise copy the link, then tap + → Import from clipboard in Happ. Allow Paste if asked.","បើមិនឃើញ សូមចម្លងតំណ រួចចុច + → Import from clipboard ក្នុង Happ។ ចុច Allow Paste បើមានសំណើ។"),
      t("Select PN-CAM, tap power and allow the VPN. Look for CONNECTED.","ជ្រើស PN-CAM ចុចប៊ូតុងភ្ជាប់ រួចអនុញ្ញាត VPN។ ពិនិត្យពាក្យ CONNECTED។")];
    case "v2box":return [
      t("Tap Open in V2Box and confirm the import.","ចុច បើកក្នុង V2Box ហើយបញ្ជាក់ការនាំចូល។"),
      t("If needed, copy the link and use Configs → + → Import config from Clipboard.","បើចាំបាច់ ចម្លងតំណ រួចចុច Configs → + → Import config from Clipboard។"),connect];
    case "v2boxpro":return [
      t("Copy the link. In V2Box Pro, open Configs and tap +.","ចម្លងតំណ។ បើក Configs ក្នុង V2Box Pro រួចចុច +។"),
      t("Choose clipboard import and allow pasting. You can also scan the QR code from another screen.","ជ្រើសការនាំចូលពី Clipboard ហើយអនុញ្ញាតឱ្យបិទភ្ជាប់។ អ្នកក៏អាចស្កេនកូដ QR ពីអេក្រង់ផ្សេងបានដែរ។"),connect];
    case "shadowrocket":return [
      t("Copy the link, open Shadowrocket and allow pasting if prompted.","ចម្លងតំណ រួចបើក Shadowrocket និងអនុញ្ញាតឱ្យបិទភ្ជាប់បើមានសំណើ។"),
      t("If the server is missing, show QR code on another screen and scan it from Home in Shadowrocket.","បើមិនឃើញម៉ាស៊ីនមេ សូមបង្ហាញកូដ QR លើអេក្រង់ផ្សេង ហើយស្កេនពី Home ក្នុង Shadowrocket។"),
      t("Select PN-CAM, turn on the connection switch and allow the VPN.","ជ្រើស PN-CAM បើកកុងតាក់ភ្ជាប់ រួចអនុញ្ញាត VPN។")];
    case "v2rayng":return [
      t("Tap Open in v2rayNG. Check the server list for PN-CAM.","ចុច បើកក្នុង v2rayNG។ រក PN-CAM ក្នុងបញ្ជីម៉ាស៊ីនមេ។"),
      t("If it is missing, copy the link, then tap + and import from the clipboard.","បើមិនឃើញ សូមចម្លងតំណ រួចចុច + និងនាំចូលពី Clipboard។"),
      t("Select PN-CAM, tap Start and accept the Android VPN prompt.","ជ្រើស PN-CAM ចុច Start ហើយអនុញ្ញាត VPN លើ Android។")];
    case "v2rayn":return [
      t("Copy the link, then open the main v2rayN window.","ចម្លងតំណ រួចបើកផ្ទាំងមេរបស់ v2rayN។"),
      t("Press Ctrl + V (⌘ + V on Mac) or import from the clipboard in the server menu.","ចុច Ctrl + V (⌘ + V លើ Mac) ឬនាំចូលពី Clipboard ក្នុងម៉ឺនុយម៉ាស៊ីនមេ។"),
      t("Set PN-CAM as the active server. Enable the system proxy for compatible apps, or use TUN for device traffic.","ដាក់ PN-CAM ជាម៉ាស៊ីនមេសកម្ម។ បើក System Proxy សម្រាប់កម្មវិធីដែលគាំទ្រ ឬបើក TUN សម្រាប់ឧបករណ៍។")];
    case "netmod":return [
      t("Copy the link. In NetMod, choose a V2Ray or VLESS profile.","ចម្លងតំណ។ ក្នុង NetMod ជ្រើសប្រូហ្វាល់ V2Ray ឬ VLESS។"),
      t("Import the link from the clipboard. On Android you can also scan the QR code from a second screen.","នាំចូលតំណពី Clipboard។ លើ Android អ្នកក៏អាចស្កេនកូដ QR ពីអេក្រង់ផ្សេងបានដែរ។"),connect];
  }
}

${launchClientScript}
`;
