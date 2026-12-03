import { Body, Controller, Post, Request, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { CreateBusinessDto } from './dto/create-business.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../common/authenticated-user';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Post('businesses')
  @UseGuards(JwtAuthGuard)
  createBusiness(@Request() req: { user: AuthenticatedUser }, @Body() dto: CreateBusinessDto) {
    return this.auth.createBusiness(req.user.userId, dto.name, dto.businessType);
  }
}
