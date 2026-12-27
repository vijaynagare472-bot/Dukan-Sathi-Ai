import { IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsString()
  identifier: string;

  @IsString()
  @MinLength(8)
  password: string;
}

export class FirebaseLoginDto {
  @IsString()
  @MinLength(10)
  idToken: string;
}

export class GoogleLoginDto {
  @IsString()
  @MinLength(10)
  idToken: string;
}

export class RefreshTokenDto {
  @IsString()
  @MinLength(20)
  refreshToken: string;
}

export class SwitchBusinessDto {
  @IsString()
  @MinLength(5)
  businessId: string;
}
