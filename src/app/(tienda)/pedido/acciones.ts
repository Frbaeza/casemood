"use server";

import { z } from "zod";
import { getProductosPorId } from "@/lib/catalog";

export type ProductoVigente = { productoId: number; slug: string; nombre: string; precio: number; imagen: string | null };

/** Precio, nombre y foto actuales de los productos del pedido (solo los activos). */
export async function revisarPedido(ids: number[]): Promise<ProductoVigente[]> {
  const lista = z.array(z.number().int().positive()).max(100).safeParse(ids);
  if (!lista.success || lista.data.length === 0) return [];
  const productos = await getProductosPorId(lista.data);
  return productos.map((p) => ({ productoId: p.id, slug: p.slug, nombre: p.nombre, precio: p.precio, imagen: p.imagenes[0] ?? null }));
}
