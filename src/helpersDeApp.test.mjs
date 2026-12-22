// Las funciones reales de App.tsx para las pruebas (se sacan del archivo, sin levantar la app)
import fs from "fs";
const src = fs.readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
const saca = ini => { const i = src.indexOf(ini); if (i < 0) throw new Error("no está: " + ini);
  if (ini.startsWith("function")) return src.slice(i, src.indexOf("\n}", i) + 2);
  const fin = src.slice(i).search(/;\r?\n(?=[^\s}]|\r?\n)/); return src.slice(i, i + fin + 1); };
const partes = ["const normTxt =", "const limpiaNombre =", "const daysSince =", "const modeloUnidad =", "const mismaRuta =", "const tarifasDe =", "const totalTarifa =", "const folioCP =", "const foliosDe =",
  "function ivaTotal(", "const esSinFactura =", "function totalTrip(", "function puntajeCfdi(", "const viajesDeCfdi =", "function amparoFactura(", "const facturaIncompleta =", "function serviciosParaFactura("];
export const h = new Function(partes.map(saca).join("\n") + "\nreturn { normTxt, daysSince, modeloUnidad, mismaRuta, tarifasDe, totalTarifa, folioCP, foliosDe, esSinFactura, totalTrip, puntajeCfdi, viajesDeCfdi, amparo: amparoFactura, facturaIncompleta, serviciosParaFactura };")();
