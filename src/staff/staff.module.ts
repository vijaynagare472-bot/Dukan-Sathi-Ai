import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Injectable, Module, NotFoundException } from '@nestjs/common';
import { IsDateString, IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';

const SALARY_TYPES = ['SALARY_PAYMENT', 'ADVANCE'] as const;
const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD'] as const;

export class CreateStaffDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  designation?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  monthlySalary?: number;

  @IsOptional()
  @IsDateString()
  joiningDate?: string;
}

export class SalaryDto {
  @IsEnum(SALARY_TYPES)
  type: string;

  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsEnum(PAYMENT_METHODS)
  paidVia: string;

  @IsOptional()
  @IsDateString()
  periodMonth?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class AttendanceDto {
  @IsDateString()
  date: string;

  @IsEnum(['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE'])
  status: string;
}

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(businessId: string) {
    return this.prisma.staff.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' } });
  }

  async create(user: AuthenticatedUser, dto: CreateStaffDto) {
    const staff = await this.prisma.staff.create({
      data: {
        businessId: user.businessId,
        name: dto.name,
        mobile: dto.mobile,
        designation: dto.designation,
        monthlySalary: dto.monthlySalary ?? 0,
        joiningDate: dto.joiningDate ? new Date(dto.joiningDate) : null,
      },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'CREATE',
      entityType: 'Staff',
      entityId: staff.id,
      after: staff,
    });
    return staff;
  }

  async markAttendance(user: AuthenticatedUser, staffId: string, dto: AttendanceDto) {
    const staff = await this.prisma.staff.findFirst({ where: { id: staffId, businessId: user.businessId } });
    if (!staff) throw new NotFoundException('Staff not found');
    return this.prisma.attendance.upsert({
      where: { staffId_date: { staffId, date: new Date(dto.date) } },
      create: {
        businessId: user.businessId,
        staffId,
        date: new Date(dto.date),
        status: dto.status as never,
      },
      update: { status: dto.status as never },
    });
  }

  async paySalary(user: AuthenticatedUser, staffId: string, dto: SalaryDto) {
    const staff = await this.prisma.staff.findFirst({ where: { id: staffId, businessId: user.businessId } });
    if (!staff) throw new NotFoundException('Staff not found');

    const salary = await this.prisma.$transaction(async (tx) => {
      const created = await tx.salary.create({
        data: {
          businessId: user.businessId,
          staffId,
          type: dto.type as never,
          amount: dto.amount,
          paidVia: dto.paidVia as never,
          periodMonth: dto.periodMonth ? new Date(dto.periodMonth) : null,
          note: dto.note,
          createdById: user.userId,
        },
      });
      await tx.payment.create({
        data: {
          businessId: user.businessId,
          direction: 'OUT',
          method: dto.paidVia as never,
          amount: dto.amount,
          staffId,
          createdById: user.userId,
        },
      });
      if (dto.type === 'STAFF_SALARY') {
        await tx.expense.create({
          data: {
            businessId: user.businessId,
            category: 'STAFF_SALARY',
            amount: dto.amount,
            description: `Salary - ${staff.name}`,
            paidVia: dto.paidVia as never,
            expenseDate: new Date(),
            createdById: user.userId,
          },
        });
      }
      return created;
    });

    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'CREATE',
      entityType: 'Salary',
      entityId: salary.id,
      after: { staffId, type: dto.type, amount: dto.amount },
    });
    return salary;
  }

  async salaryHistory(businessId: string, staffId: string) {
    return this.prisma.salary.findMany({
      where: { businessId, staffId },
      orderBy: { paidAt: 'desc' },
      take: 100,
    });
  }
}

@Controller('staff')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.staff.list(user.businessId);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateStaffDto) {
    return this.staff.create(user, dto);
  }

  @Post(':id/attendance')
  attendance(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: AttendanceDto) {
    return this.staff.markAttendance(user, id, dto);
  }

  @Post(':id/salaries')
  paySalary(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: SalaryDto) {
    return this.staff.paySalary(user, id, dto);
  }

  @Get(':id/salaries')
  salaryHistory(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.staff.salaryHistory(user.businessId, id);
  }
}

@Module({
  controllers: [StaffController],
  providers: [StaffService],
  exports: [StaffService],
})

export class StaffModule {}
