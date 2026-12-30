/**
 * Is a refusal of the sign-up about step 1 (name, email, password)? The API sends a
 * message and no field name, so this reads the texts of apps/api/app/security.py, account_rules.py
 * and policy.py. A 409 is a taken address or a new policy, and the policy is on step 2.
 */
export const isAboutYou = (status: number, message: string) =>
  !/privacy policy/i.test(message) && (status === 409 || /password|email|the name\./i.test(message));
