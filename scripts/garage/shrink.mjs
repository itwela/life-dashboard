// Makes a car from Blender small enough for the site: one primitive per material, whole numbers
// instead of decimals, and meshopt packing (three.js unpacks it by itself).
//
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   node scripts/garage/shrink.mjs in.glb out.glb
import { statSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, join, meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const [from, to] = process.argv.slice(2);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(from);

// Only what has a picture on it needs to know where the picture goes.
for (const mesh of doc.getRoot().listMeshes()) {
  for (const part of mesh.listPrimitives()) {
    if (part.getMaterial()?.getBaseColorTexture()) continue;
    for (const name of part.listSemantics()) if (/^(TEXCOORD|COLOR|TANGENT)/.test(name)) part.setAttribute(name, null);
  }
}
await doc.transform(dedup(), weld(), join({ keepNamed: true }), prune(), meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
await io.write(to, doc);

const root = doc.getRoot();
let draws = 0, triangles = 0;
for (const node of root.listNodes()) for (const part of node.getMesh()?.listPrimitives() ?? []) { draws++; triangles += part.getIndices().getCount() / 3; }
console.log({ from: statSync(from).size, to: statSync(to).size, draws, triangles, materials: root.listMaterials().map((m) => m.getName()).join(" "), pictures: root.listTextures().map((t) => `${t.getMimeType()} ${t.getSize()} ${t.getImage().byteLength}`) });
