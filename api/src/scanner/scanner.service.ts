import { Injectable } from '@nestjs/common'
import { gradeHeaders, type GradeReport } from './grader.js'
import { fetchHeadersSafely, type FetchResult } from './ssrf-guard.js'

export type ScanReport = GradeReport & { finalUrl: string }

@Injectable()
export class ScannerService {
  // Its own method, so e2e tests can replace the network call without touching the SSRF rules
  fetchHeaders(url: string): Promise<FetchResult> {
    return fetchHeadersSafely(url)
  }

  async scan(url: string): Promise<ScanReport> {
    const { finalUrl, headers } = await this.fetchHeaders(url)
    return { finalUrl, ...gradeHeaders(headers) }
  }
}
