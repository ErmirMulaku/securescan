import { Module } from '@nestjs/common'
import { ScannerService } from '../scanner/scanner.service.js'
import { ScansController } from './scans.controller.js'
import { ScansService } from './scans.service.js'

@Module({
  controllers: [ScansController],
  providers: [ScannerService, ScansService],
})
export class ScansModule {}
