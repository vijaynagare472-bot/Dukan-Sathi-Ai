import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ForbiddenException, Injectable, Module, NotFoundException } from '@nestjs/common';
import { IsString, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';
import { GeminiService } from './gemini.service';

export class ChatDto {
  @IsString()
  @MinLength(1)
  message: string;
}

type Tool = {
  name: string;
  description: string;
  patterns: RegExp[];
  run: (businessId: string) => Promise<unknown>;
};

@Injectable()
export class AiService {
  private static readonly PLAN_LIMITS: Record<string, number> = {
    FREE: 20,
    STARTER: 100,
    PRO: 300,
    PREMIUM_AI: 1000,
    ENTERPRISE: 999999,
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gemini: GeminiService,
  ) {}

  private async checkUsageLimit(businessId: string) {
    const subscription = await this.prisma.subscription.findFirst({
      where: { businessId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
    });
    const limit = AiService.PLAN_LIMITS[subscription?.plan ?? 'FREE'] ?? 20;
    const now = new Date();
    const used = await this.prisma.aiConversation.count({
      where: {
        businessId,
        role: 'USER',
        createdAt: { gte: new Date(now.getFullYear(), now.getMonth(), now.getDate()) },
      },
    });
    if (used >= limit) {
      throw new ForbiddenException(
        `AI daily limit reached (${used}/${limit}). Upgrade your plan for more AI usage.`,
      );
    }
  }

  private dayRange(offsetDays = 0) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetDays);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetDays + 1);
    return { start, end };
  }

  private tools(): Tool[] {
    return [
      {
        name: 'daily_sales',
        description: 'Aaj ki bikri / daily sales report',
        patterns: [/बिक्री|बेच|sales/i],
        run: async (businessId) => {
          const { start, end } = this.dayRange();
          return this.prisma.sale.aggregate({
            where: { businessId, status: { not: 'CANCELLED' }, createdAt: { gte: start, lt: end } },
            _sum: { total: true, costTotal: true },
            _count: true,
          });
        },
      },
      {
        name: 'daily_expenses',
        description: 'Aaj ka kharcha',
        patterns: [/खर्च|expense/i],
        run: async (businessId) => {
          const { start, end } = this.dayRange();
          return this.prisma.expense.aggregate({
            where: { businessId, expenseDate: { gte: start, lt: end } },
            _sum: { amount: true },
          });
        },
      },
      {
        name: 'low_stock',
        description: 'Low stock products',
        patterns: [/स्टॉक|stock/i],
        run: async (businessId) => {
          const products = await this.prisma.product.findMany({
            where: { businessId, isActive: true, trackInventory: true },
            select: { name: true, stockQty: true, minStockLevel: true },
          });
          return products.filter(
            (p) =>
              Number(p.stockQty) <= 0 ||
              (Number(p.minStockLevel) > 0 && Number(p.stockQty) <= Number(p.minStockLevel)),
          );
        },
      },
      {
        name: 'top_products',
        description: 'Sabse zyada bikne wale products (last 30 days)',
        patterns: [/ज्यादा बिक|top|best/i],
        run: async (businessId) => {
          const { start } = this.dayRange(30);
          return this.prisma.saleItem.groupBy({
            by: ['productName'],
            where: { sale: { businessId, status: { not: 'CANCELLED' }, createdAt: { gte: start } } },
            _sum: { quantity: true, lineTotal: true },
            orderBy: { _sum: { quantity: 'desc' } },
            take: 10,
          });
        },
      },
      {
        name: 'pending_salary',
        description: 'Pending staff salary overview',
        patterns: [/सैलरी|salary/i],
        run: async (businessId) => {
          const staff = await this.prisma.staff.findMany({ where: { businessId, isActive: true } });
          const now = new Date();
          const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
          const paid = await this.prisma.salary.groupBy({
            by: ['staffId'],
            where: { businessId, type: 'SALARY_PAYMENT', paidAt: { gte: monthStart } },
            _sum: { amount: true },
          });
          const paidMap = new Map(paid.map((p) => [p.staffId, Number(p._sum.amount ?? 0)]));
          return staff.map((s) => ({
            name: s.name,
            monthlySalary: Number(s.monthlySalary),
            paidThisMonth: paidMap.get(s.id) ?? 0,
            pending: Math.max(Number(s.monthlySalary) - (paidMap.get(s.id) ?? 0), 0),
          }));
        },
      },
      {
        name: 'supplier_dues',
        description: 'Supplier pending payments',
        patterns: [/सप्लायर|supplier|उधार/i],
        run: async (businessId) =>
          this.prisma.purchase.findMany({
            where: { businessId, status: { in: ['PENDING_PAYMENT', 'PARTIALLY_PAID'] } },
            select: { id: true, supplierId: true, total: true, paidAmount: true, dueAmount: true },
          }),
      },
      {
        name: 'customer_dues',
        description: 'Customer pending dues',
        patterns: [/ग्राहक|customer|बाकी/i],
        run: async (businessId) =>
          this.prisma.customer.findMany({
            where: { businessId, creditBalance: { gt: 0 } },
            select: { name: true, mobile: true, creditBalance: true },
          }),
      },
    ];
  }

  async chat(user: AuthenticatedUser, message: string) {
    await this.checkUsageLimit(user.businessId);
    const tool = this.tools().find((t) => t.patterns.some((p) => p.test(message)));

    await this.prisma.aiConversation.create({
      data: { businessId: user.businessId, userId: user.userId, role: 'USER', content: message },
    });

    let result: unknown;
    let reply: string;
    if (tool) {
      result = await tool.run(user.businessId);
      if (this.gemini.enabled) {
        try {
          reply = await this.gemini.answer(message, { [tool.name]: result });
        } catch {
          reply = `${tool.name}: report generated`;
        }
      } else {
        reply = `${tool.name}: report generated`;
      }
      await this.prisma.aiConversation.create({
        data: {
          businessId: user.businessId,
          userId: user.userId,
          role: 'ASSISTANT',
          content: reply,
          metadata: { tool: tool.name, aiEngine: this.gemini.enabled ? 'gemini' : 'rule-based' },
        },
      });
      await this.audit.log({
        businessId: user.businessId,
        userId: user.userId,
        action: 'AI_ACTION',
        entityType: 'AiTool',
        entityId: tool.name,
        after: { question: message, readOnly: true },
      });
    } else {
      reply = 'यह सवाल अभी सपोर्टेड नहीं है। Gemini integration Phase 4 में जोड़ा जाएगा।';
    }

    return { reply, tool: tool?.name ?? null, data: result ?? null };
  }

  listTools() {
    return this.tools().map((t) => ({ name: t.name, description: t.description }));
  }

  async proposeAction(user: AuthenticatedUser, toolName: string, args: Record<string, unknown>) {
    const action = await this.prisma.aiAction.create({
      data: {
        businessId: user.businessId,
        userId: user.userId,
        toolName,
        arguments: args as object,
        approved: false,
      },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'AI_ACTION',
      entityType: 'AiAction',
      entityId: action.id,
      after: { toolName, args, proposed: true },
    });
    return action;
  }

  async approveAndExecute(user: AuthenticatedUser, actionId: string) {
    const action = await this.prisma.aiAction.findFirst({
      where: { id: actionId, businessId: user.businessId },
    });
    if (!action) throw new NotFoundException('AI action not found');
    if (action.approved) throw new ForbiddenException('Already executed');

    const executed = await this.executeTool(user, action.toolName, action.arguments as Record<string, unknown>);

    await this.prisma.aiAction.update({
      where: { id: actionId },
      data: { approved: true, executedAt: new Date() },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'AI_ACTION',
      entityType: 'AiAction',
      entityId: actionId,
      after: { approved: true, executed: true },
    });
    return executed;
  }

  private async executeTool(user: AuthenticatedUser, toolName: string, args: Record<string, unknown>) {
    if (toolName !== 'record_expense') {
      throw new ForbiddenException('Tool not allowed for AI execution');
    }
    return this.prisma.expense.create({
      data: {
        businessId: user.businessId,
        category: ((args.category as string) ?? 'OTHER') as never,
        amount: Number(args.amount),
        description: (args.description as string) ?? 'AI recorded expense',
        paidVia: 'CASH',
        expenseDate: new Date(),
        createdById: user.userId,
      },
    });
  }
}

@Controller('ai')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
@Roles('OWNER', 'MANAGER')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('tools')
  tools() {
    return this.ai.listTools();
  }

  @Post('chat')
  chat(@CurrentUser() user: AuthenticatedUser, @Body() dto: ChatDto) {
    return this.ai.chat(user, dto.message);
  }

  @Post('actions')
  propose(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: { toolName: string; args: Record<string, unknown> },
  ) {
    return this.ai.proposeAction(user, dto.toolName, dto.args);
  }

  @Post('actions/:id/approve')
  approve(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.ai.approveAndExecute(user, id);
  }
}

@Module({
  controllers: [AiController],
  providers: [AiService, GeminiService],
  exports: [AiService],
})
export class AiModule {}
