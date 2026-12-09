const https = require("https");
const crypto = require("crypto");

const SOLIS_HMAC_SECRET = "5704383536604a8bb94c83ebc059aa8c";
const SOLIS_KEY_ID = "2424";
let sessionCookie = null;

function md5Base64(str) { return crypto.createHash("md5").update(str, "utf8").digest("base64"); }
function hmacSha1Base64(key, data) { return crypto.createHmac("sha1", key).update(data, "utf8").digest("base64"); }

function solisPost(apiPath, body = {}) {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const date = new Date().toUTCString();
    const contentMd5 = md5Base64(bodyStr);
    const signPath = apiPath.replace(/^\/api/, "");
    const signStr = `POST\n${contentMd5}\napplication/json\n${date}\n${signPath}`;
    const signature = hmacSha1Base64(SOLIS_HMAC_SECRET, signStr);

    const headers = {
      "Content-Type": "application/json;charset=UTF-8",
      "Content-MD5": contentMd5,
      "Authorization": `WEB ${SOLIS_KEY_ID}:${signature}`,
      "Time": date,
      "Accept": "application/json, text/plain, */*",
      "Language": "2",
      "X-Cloud-Platform": "GLY",
      "Version": "5.3.001",
      "Platform": "Web",
      "Content-Length": Buffer.byteLength(bodyStr),
    };
    if (sessionCookie) headers["Cookie"] = sessionCookie;

    const req = https.request("https://www.soliscloud.com" + apiPath, { method: "POST", headers, timeout: 25000 }, (res) => {
      if (res.headers["set-cookie"]) sessionCookie = res.headers["set-cookie"].map((c) => c.split(";")[0]).join("; ");
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try { resolve(JSON.parse(data)); } catch { resolve({ raw: data }); }
      });
    });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

const ALL_INVERTER_SNS = [
  "1053050258180057",
  "1053050258140015",
  "1053050258110159",
  "1053010259280019",
  "1053050258180112",
  "1053050255210107",
  "1031731257050184",
  "1033161256090193",
  "1033320253150969"
];

async function main() {
  const passMd5 = crypto.createHash("md5").update("POWER2GO").digest("hex");
  await solisPost("/api/user/login2", {
    userInfo: "Qasim Moosvi", passWord: passMd5, yingZhenType: 1, localTime: Date.now(), localTimeZone: 5, language: "2"
  });
  
  const map = {};
  for (const sn of ALL_INVERTER_SNS) {
    const res = await solisPost("/api/inverter/detail", { sn });
    map[sn] = res.data?.id;
    console.log(`${sn} => ${res.data?.id}`);
    await new Promise(r => setTimeout(r, 200));
  }
  console.log('Final mapping:', JSON.stringify(map, null, 2));
}
main().catch(console.error);
