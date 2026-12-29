import { estIndexable, planDuSite } from '../../shared/referencement'
import { getSiteUrl } from '../utils/emailService'

/** Le plan du site : les pages qui présentent Flowvent, en production seulement. */
export default defineEventHandler((event) => {
  if (!estIndexable(process.env)) {
    throw createError({ status: 404, message: 'Plan du site indisponible' })
  }
  setResponseHeader(event, 'content-type', 'application/xml; charset=utf-8')
  return planDuSite(getSiteUrl())
})
