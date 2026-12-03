import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';

@Injectable()
export class BusinessesService {
  constructor(private readonly prisma: PrismaService) {}

  listForUser(userId: string) {
    return this.prisma.business.findMany({
      where: { members: { some: { userId, isActive: true } } },
      include: { members: { where: { userId } } },
    });
  }

  async dashboard(businessId: string) {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [todaySales, monthSales, monthExpenses, pendingDues, lowStock, monthPurchasesDue] =
      await Promise.all([
        this.prisma.sale.aggregate({
          where: { businessId, status: { not: 'CANCELLED' }, createdAt: { gte: startOfToday } },
          _sum: { total: true, costTotal: true, paidAmount: true },
          _count: true,
        }),
        this.prisma.sale.aggregate({
          where: { businessId, status: { not: 'CANCELLED' }, createdAt: { gte: startOfMonth } },
          _sum: { total: true, costTotal: true },
        }),
        this.prisma.expense.aggregate({
          where: { businessId, expenseDate: { gte: startOfMonth } },
          _sum: { amount: true },
        }),
        this.prisma.sale.aggregate({
          where: { businessId, status: { in: ['PENDING_PAYMENT', 'PARTIALLY_PAID'] } },
          _sum: { dueAmount: true },
        }),
        this.prisma.product.findMany({
          where: { businessId, isActive: true, trackInventory: true },
          select: { id: true, name: true, stockQty: true, minStockLevel: true },
        }),
        this.prisma.purchase.aggregate({
          where: { businessId, status: { in: ['PENDING_PAYMENT', 'PARTIALLY_PAID'] } },
          _sum: { dueAmount: true },
        }),
      ]);

    const lowStockProducts = lowStock
      .filter(
        (p) =>
          Number(p.stockQty) <= 0 ||
          (Number(p.minStockLevel) > 0 && Number(p.stockQty) <= Number(p.minStockLevel)),
      )
      .slice(0, 20);

    const todaySalesTotal = Number(todaySales._sum.total ?? 0);
    const todayCost = Number(todaySales._sum.costTotal ?? 0);
    const monthSalesTotal = Number(monthSales._sum.total ?? 0);
    const monthCost = Number(monthSales._sum.costTotal ?? 0);
    const monthExpenseTotal = Number(monthExpenses._sum.amount ?? 0);

    return {
      today: {
        sales: todaySalesTotal,
        orders: todaySales._count,
        grossProfit: todaySalesTotal - todayCost,
        cashCollection: Number(todaySales._sum.paidAmount ?? 0),
      },
      month: {
        sales: monthSalesTotal,
        grossProfit: monthSalesTotal - monthCost,
        expenses: monthExpenseTotal,
        netOperatingProfit: monthSalesTotal - monthCost - monthExpenseTotal,
      },
      pending: {
        customerDues: Number(pendingDues._sum.dueAmount ?? 0),
        supplierDues: Number(monthPurchasesDue._sum.dueAmount ?? 0),
      },
      lowStockProducts,
    };
  }
}
