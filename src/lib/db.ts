import { cache } from "react";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "@/generated/prisma/client";
import { invalidarCatalogo } from "@/lib/catalogo-guardado";
import { getEnv } from "@/lib/env";

/** Tablas que forman la copia del catálogo que leen las páginas públicas (ver catalogo-guardado.ts). */
const DEL_CATALOGO = new Set([
  "Configuracion",
  "Categoria",
  "Modelo",
  "Variante",
  "Producto",
  "ImagenProducto",
  "ProductoVariante",
  "ZonaEnvio",
  "RegionEnvio",
]);
const ESCRITURAS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

/**
 * Cliente Prisma para el request actual.
 * En Workers no se puede reutilizar una conexión entre requests, por eso no hay cliente global;
 * `cache` lo comparte solo dentro del mismo render de servidor.
 * Cada cambio a una tabla del catálogo invalida la copia guardada, para que la tienda lo muestre.
 */
export const getDb = cache(async (): Promise<PrismaClient> => {
  const env = await getEnv();
  const adapter = new PrismaNeon({ connectionString: env.DATABASE_URL });
  const db = new PrismaClient({ adapter }).$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const resultado = await query(args);
          if (ESCRITURAS.has(operation) && DEL_CATALOGO.has(model)) await invalidarCatalogo();
          return resultado;
        },
      },
    },
  });
  // La extensión solo agrega el aviso después de escribir; la API es la misma del cliente.
  return db as unknown as PrismaClient;
});
