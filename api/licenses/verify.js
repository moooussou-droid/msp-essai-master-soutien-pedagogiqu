import { handlePublicLicenseVerify } from '../../server/licenseManagement.js';

export default async function handler(req, res) {
  return handlePublicLicenseVerify(req, res);
}
