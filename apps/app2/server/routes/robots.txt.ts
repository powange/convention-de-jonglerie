import { estIndexable, robotsTxt } from '../../shared/referencement'
import { getSiteUrl } from '../utils/emailService'

/** Les consignes aux moteurs de recherche (cf. shared/referencement.ts). */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
  return robotsTxt(getSiteUrl(), estIndexable(process.env))
})
