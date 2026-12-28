import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../common/audit/audit.service';
import { CreateProductDto, UpdateProductDto } from './dto/product.dto';

interface Actor {
  userId: string;
  businessId: string;
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async resolveCategoryId(businessId: string, categoryId?: string, categoryName?: string): Promise<string | undefined> {
    if (categoryId) return categoryId;
    const clean = categoryName?.trim();
    if (!clean) return undefined;
    const cat = await this.prisma.category.upsert({
      where: { businessId_name: { businessId, name: clean } },
      update: { isActive: true },
      create: { businessId, name: clean },
    });
    return cat.id;
  }

  async list(businessId: string, opts: { search?: string; lowStock?: boolean; skip?: number; take?: number }) {
    const products = await this.prisma.product.findMany({
      where: {
        businessId,
        isActive: true,
        deletedAt: null,
        ...(opts.search ? { name: { contains: opts.search, mode: 'insensitive' } } : {}),
      },
      include: { category: { select: { id: true, name: true } } },
      skip: opts.lowStock ? undefined : opts.skip,
      take: opts.lowStock ? undefined : (opts.take ?? 100),
      orderBy: { createdAt: 'desc' },
    });

    if (!opts.lowStock) return products;

    return products
      .filter(
        (p) =>
          p.trackInventory &&
          (Number(p.stockQty) <= 0 ||
            (Number(p.minStockLevel) > 0 && Number(p.stockQty) <= Number(p.minStockLevel))),
      )
      .slice(opts.skip ?? 0, (opts.skip ?? 0) + (opts.take ?? 100));
  }

  async get(businessId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, businessId, deletedAt: null },
      include: { category: { select: { id: true, name: true } } },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async create(actor: Actor, dto: CreateProductDto) {
    const { openingStock = 0, categoryName, categoryId, ...data } = dto;
    const resolvedCatId = await this.resolveCategoryId(actor.businessId, categoryId, categoryName);

    if (dto.clientUuid) {
      const existing = await this.prisma.product.findFirst({
        where: { businessId: actor.businessId, clientUuid: dto.clientUuid },
      });
      if (existing) {
        return this.prisma.product.update({
          where: { id: existing.id },
          data: {
            name: dto.name,
            categoryId: resolvedCatId ?? existing.categoryId,
            unit: dto.unit ?? existing.unit,
            hsn: dto.hsn !== undefined ? dto.hsn : existing.hsn,
            barcode: dto.barcode !== undefined ? dto.barcode : existing.barcode,
            purchasePrice: dto.purchasePrice ?? existing.purchasePrice,
            sellingPrice: dto.sellingPrice ?? existing.sellingPrice,
            taxPercent: dto.taxPercent ?? existing.taxPercent,
            minStockLevel: dto.minStockLevel ?? existing.minStockLevel,
            ...(dto.photoUrl !== undefined ? { photoUrl: dto.photoUrl } : {}),
            ...(dto.photoPreset !== undefined ? { photoPreset: dto.photoPreset } : {}),
            isActive: true,
            deletedAt: null,
            syncVersion: { increment: 1 },
          },
        });
      }
    }

    const product = await this.prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          ...data,
          businessId: actor.businessId,
          categoryId: resolvedCatId,
          stockQty: openingStock,
        },
      });
      if (openingStock > 0 && (dto.trackInventory ?? true)) {
        await tx.stockMovement.create({
          data: {
            businessId: actor.businessId,
            productId: created.id,
            type: 'OPENING',
            quantity: openingStock,
            unitCost: dto.purchasePrice ?? 0,
          },
        });
      }
      return created;
    });

    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'CREATE',
      entityType: 'Product',
      entityId: product.id,
      after: product,
    });
    return product;
  }

  async update(actor: Actor, id: string, dto: UpdateProductDto) {
    const before = await this.get(actor.businessId, id);
    const { categoryName, categoryId, ...rest } = dto;
    const resolvedCatId = await this.resolveCategoryId(actor.businessId, categoryId, categoryName);

    const after = await this.prisma.product.update({
      where: { id },
      data: {
        ...rest,
        ...(resolvedCatId !== undefined ? { categoryId: resolvedCatId } : {}),
        syncVersion: { increment: 1 },
      },
    });
    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'UPDATE',
      entityType: 'Product',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  async adjustStock(actor: Actor, id: string, quantity: number, reason: 'ADJUSTMENT' | 'WASTAGE', note?: string) {
    const product = await this.get(actor.businessId, id);
    if (!product.trackInventory) throw new ForbiddenException('Product does not track inventory');

    return this.prisma.$transaction(async (tx) => {
      const nextQty = Math.max(0, Number(product.stockQty) + quantity);
      const updated = await tx.product.update({
        where: { id },
        data: { stockQty: nextQty, syncVersion: { increment: 1 } },
      });
      await tx.stockMovement.create({
        data: {
          businessId: actor.businessId,
          productId: id,
          type: reason,
          quantity,
          note,
        },
      });
      await this.audit.log({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'UPDATE',
        entityType: 'StockMovement',
        entityId: id,
        before: { stockQty: product.stockQty },
        after: { stockQty: updated.stockQty, reason, note },
      });
      return updated;
    });
  }

  movements(businessId: string, productId?: string) {
    return this.prisma.stockMovement.findMany({
      where: { businessId, ...(productId ? { productId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async valuation(businessId: string) {
    const products = await this.prisma.product.findMany({
      where: { businessId, isActive: true, deletedAt: null, trackInventory: true },
      select: { stockQty: true, purchasePrice: true },
    });
    const totalQuantity = products.reduce((sum, p) => sum + Number(p.stockQty), 0);
    const totalValue = products.reduce(
      (sum, p) => sum + Number(p.stockQty) * Number(p.purchasePrice),
      0,
    );
    return { totalQuantity, totalValue };
  }
}
