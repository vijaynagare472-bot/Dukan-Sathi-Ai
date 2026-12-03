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
