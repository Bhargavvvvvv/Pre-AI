import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { copyFileSync, cpSync, symlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";

export const ownerClaims = {
  email: "curator.test@gmail.com",
  email_verified: true,
};
export const testClientId = "123456789-test.apps.googleusercontent.com";
const { privateKey, publicKey } = await generateKeyPair("RS256");
export async function credential(nonce, sub, extra = {}) {
  return new SignJWT({ nonce, ...extra })
    .setIssuer("https://accounts.google.com")
    .setSubject(sub)
    .setAudience(testClientId)
    .setIssuedAt()
    .setExpirationTime("4m")
    .setProtectedHeader({ alg: "RS256", kid: "test-only" })
    .sign(privateKey);
}

// Only the disposable project gets a simulated Google certificate response.
// Production always verifies signatures against Google's own key set.
export async function testProject(folder) {
  const key = randomUUID();
  copyFileSync("wrangler.jsonc", folder + "/wrangler.jsonc");
  for (const name of ["dist", "server", "shared", "node_modules"])
    symlinkSync(resolve(name), folder + "/" + name);
  cpSync("functions", folder + "/functions", { recursive: true });
  writeFileSync(
    folder + "/.dev.vars",
    "ADMIN_KEY=" +
      key +
      "\nGOOGLE_CLIENT_ID=" +
      testClientId +
      "\nGOOGLE_CURATOR_EMAIL=" +
      ownerClaims.email +
      "\n",
    { mode: 0o600 },
  );
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: "test-only",
    alg: "RS256",
    use: "sig",
  };
  writeFileSync(
    folder + "/functions/_middleware.ts",
    `
    const network=globalThis.fetch;
    globalThis.fetch=async (input,init)=>{
      if(String(input)==="https://www.googleapis.com/oauth2/v3/certs")return Response.json({keys:[${JSON.stringify(jwk)}]});
      if(["TestPost","SmallPost"].some(id => String(input)==="https://www.instagram.com/p/"+id+"/embed/captioned/")){
        const head = '<a class="Username" href="https://www.instagram.com/example/">Example</a><time datetime="2019-01-01"></time>';
        return new Response(new ReadableStream({
          start(controller){
            controller.enqueue(new TextEncoder().encode(head));
            if(String(input).includes("/TestPost/")) controller.enqueue(new Uint8Array(2 * 1024 * 1024));
            controller.close();
          }
        }), {headers: {"Content-Type":"text/html"}});
      }
      if(String(input).startsWith("https://"))return new Response("",{status:403});
      return network(input,init);
    };
    export const onRequest=({next})=>next();
  `,
  );
  return key;
}

export async function googleButton(page, sub, claims = {}) {
  await page.exposeFunction("testGoogleCredential", (nonce) =>
    credential(nonce, sub, claims),
  );
  await page.route("https://accounts.google.com/gsi/client?hl=en", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
      window.google={accounts:{id:{
        initialize(options){this.options=options},
        disableAutoSelect(){},
        renderButton(target){
          const button=document.createElement("button");
          button.textContent="Continue with Google";
          button.onclick=async()=>this.options.callback({credential:await window.testGoogleCredential(this.options.nonce)});
          target.append(button);
        }
      }}};
    `,
    }),
  );
}
