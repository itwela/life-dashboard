// Makes the phone's copy of a car that shrink.mjs has already packed: the same parts and materials, with
// fewer triangles where nobody can see the difference on a small screen.
//
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   node scripts/garage/lighter.mjs in.glb out.glb [share of triangles to aim for] [most it may move, as a share of the part]
import { statSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, meshopt, prune, simplifyPrimitive, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const [from, to, share = "0.4", error = "0.002"] = process.argv.slice(2);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(from);
await doc.transform(dequantize(), weld());
/** What is printed or glows is only a few faces, and has to stay where its picture is. */
const KEEP = /^(odometer|inside-dials|plate)$/;
for (const mesh of doc.getRoot().listMeshes()) {
  for (const part of mesh.listPrimitives()) {
    if (part.getIndices().getCount() < 1500 || KEEP.test(part.getMaterial()?.getName() ?? "")) continue;
    // Every reflection runs over the paint, so it shows the smallest dent. It gives up far less than the rest.
    const paint = part.getMaterial()?.getName() === "paint";
    simplifyPrimitive(part, { simplifier: MeshoptSimplifier, ratio: paint ? 0.6 : +share, error: paint ? +error / 8 : +error });
  }
}
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
await io.write(to, doc);
let triangles = 0;
for (const node of doc.getRoot().listNodes()) for (const part of node.getMesh()?.listPrimitives() ?? []) triangles += part.getIndices().getCount() / 3;
console.log({ from: statSync(from).size, to: statSync(to).size, triangles });
