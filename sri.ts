// Preenche os hashes de integridade (SRI) em consent/index.html a partir dos arquivos de assets/.
// Uso: deno run --allow-read=. --allow-write=consent/index.html sri.ts
const hash = async (p: string) => {
  const d = await crypto.subtle.digest("SHA-384", await Deno.readFile(p));
  return "sha384-" + btoa(String.fromCharCode(...new Uint8Array(d)));
};
const alvo = "consent/index.html";
let html = await Deno.readTextFile(alvo);
const mapa: Record<string, string> = {
  "../assets/estilo.css": await hash("assets/estilo.css"),
  "../assets/supabase-2.120.0.js": await hash("assets/supabase-2.120.0.js"),
  "../assets/app.js": await hash("assets/app.js"),
};
for (const [arquivo, h] of Object.entries(mapa)) {
  const re = new RegExp(`((?:href|src)="${arquivo.replace(/[.]/g, "\\.")}" integrity=")[^"]*(")`);
  if (!re.test(html)) throw new Error(`não achei ${arquivo}`);
  html = html.replace(re, `$1${h}$2`);
}
await Deno.writeTextFile(alvo, html);
console.log("SRI atualizado:", Object.keys(mapa).length, "arquivos");
