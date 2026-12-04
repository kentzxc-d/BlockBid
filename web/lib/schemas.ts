import { z } from "zod";

// --- Custom Sanitizers & Reusable Types ---

const sanitizeHtml = (val: string) => val.replace(/<(script|iframe|object|embed|svg|math)[^>]*>.*?<\/\1>/gi, "").replace(/on\w+="[^"]*"/gi, "");

const createSanitizedString = (min?: number, max?: number) => {
  let schema = z.string();
  if (min !== undefined) schema = schema.min(min);
  if (max !== undefined) schema = schema.max(max);
  return schema.transform(sanitizeHtml);
};

const SanitizedString = createSanitizedString();
const EthereumAddress = z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Ethereum address format");

export function escapeHtml(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const SafeHttpUrl = z
  .string()
  .url()
  .refine((u) => /^https?:\/\//i.test(u), "URL must use http or https");

// --- API Route Schemas ---

const profileBaseFields = {
  entity_type: z.enum(["individual", "company", "government", "ngo"]).optional().nullable(),
  nickname: createSanitizedString(undefined, 100).optional().nullable(),
  wallet_address: z.string().optional().nullable(), // Relaxed to allow either email or eth address
  avatar_url: SafeHttpUrl.optional().nullable(),
  location: createSanitizedString(undefined, 200).optional().nullable(),
  contact_name: createSanitizedString(undefined, 100).optional().nullable(),
  contact_number: z.string().max(20).optional().nullable(),
};

export const ProfileSchema = z.object({
  id: z.string(), // Changed to string to accept Privy DIDs (e.g., did:privy:...)
  role: z.enum(["supplier", "agency", "requestor"]),
  ...profileBaseFields,
});

export const ProfileUpdateSchema = z.object({
  id: z.string().min(1),
  ...profileBaseFields,
});

const EntityId = z.string().min(1, "ID is required");

const coerceOptionalPositiveNumber = z.preprocess((val) => {
  if (val === "" || val === undefined || val === null) return null;
  if (typeof val === "string") {
    const parsed = Number(val.trim());
    return Number.isNaN(parsed) ? val : parsed;
  }
  return val;
}, z.number().positive().finite().nullable().optional());

export const IdQuerySchema = z.object({
  id: EntityId.optional(),
  wallet_address: EthereumAddress.optional(),
});

export const AcquisitionSchema = z.object({
  requestor_id: EntityId,
  title: createSanitizedString(3, 255),
  description: SanitizedString.optional().nullable(),
  deadline: z.string().refine((val) => !Number.isNaN(Date.parse(val)), "Invalid deadline date"),
  budget: coerceOptionalPositiveNumber,
  location: createSanitizedString(undefined, 200).optional().nullable(),
  contact_name: createSanitizedString(undefined, 100).optional().nullable(),
  contact_number: z.string().max(30).optional().nullable(),
  criteria: z.array(
    z.object({
      id: z.string().optional(),
      name: createSanitizedString(1, 200).optional(),
      description: SanitizedString.optional().nullable(),
      weight: z.coerce.number().min(0).max(100)
    }).refine(
      (c) => Boolean((c.name && c.name.trim()) || (c.description && c.description.trim())),
      "Criterion name or description is required"
    )
  ).min(1, "At least one criterion is required")
});

const BidValueSchema = z.union([
  z.object({
    criteria_id: z.string().min(1),
    value: SanitizedString
  }),
  z.object({
    criterion_id: z.string().min(1),
    proposed_value: SanitizedString
  }).transform((item) => ({
    criteria_id: item.criterion_id,
    value: item.proposed_value
  }))
]);

export const BidSchema = z.object({
  project_id: z.string().uuid(),
  supplier_id: EntityId,
  anonymous_alias: createSanitizedString(3, 100),
  on_chain_hash: z.string().min(10).optional().nullable(),
  bid_values: z.array(BidValueSchema).min(1, "Bid values are required")
});

const EvaluateCriterionSchema = z.object({
  id: z.string().optional(),
  name: SanitizedString.optional(),
  description: SanitizedString.optional().nullable(),
  weight: z.coerce.number()
}).transform((c) => ({
  ...c,
  name: c.name || c.description || "Criterion"
}));

const EvaluateBidInputSchema = z.union([
  z.object({
    bidId: EntityId,
    supplierAlias: SanitizedString,
    proposalAnswers: z.array(
      z.object({
        criteria: SanitizedString,
        value: z.any()
      })
    )
  }),
  z.object({
    id: EntityId,
    supplier_id: EntityId.optional(),
    anonymous_alias: SanitizedString,
    bid_values: z.record(z.string(), z.any())
  })
]);

export const EvaluateBidsSchema = z.object({
  procurementDetails: z.object({
    title: SanitizedString.optional().nullable(),
    description: SanitizedString.optional().nullable(),
    budget: z.union([z.number(), SanitizedString]).optional().nullable()
  }).optional(),
  criteria: z.array(EvaluateCriterionSchema).min(1),
  bids: z.array(EvaluateBidInputSchema)
});

export const BenchmarkProposalSchema = z.object({
  supplier_id: EntityId,
  item_name: createSanitizedString(2),
  category: SanitizedString,
  subcategory: SanitizedString.optional().nullable(),
  specs_description: SanitizedString.optional().nullable(),
  proposed_price: z.number().positive(),
  proof_link: SafeHttpUrl.optional().nullable()
});

export const AdminUsersSchema = z.object({
  admin_id: EntityId,
  target_user_id: EntityId,
  new_role: z.enum(["supplier", "agency", "admin", "ict_head", "requestor", "both", "banned"])
});

export const AdminApproveSchema = z.object({
  project_id: z.string().uuid(),
  status: z.enum(["approve", "reject"]),
  reason: SanitizedString.optional().nullable(),
  rejection_reason: SanitizedString.optional().nullable(),
  reviewer_id: EntityId.optional().nullable()
});

export const CheckoutSchema = z
  .object({
    amount: z.number().finite().min(100).max(5_000_000),
    userAddress: EthereumAddress,
    method: z.enum(["card", "gcash"]).optional(),
    paymentMethodId: z
      .string()
      .regex(/^pm_[A-Za-z0-9]+$/, "Invalid payment method token")
      .optional(),
    returnTo: z.string().max(200).optional(),
  })
  .strict();

export const GasSponsorSchema = z.object({
  user_id: EntityId,
  wallet_address: EthereumAddress
});

export const WithdrawalSchema = z.object({
  amount: z
    .number()
    .finite()
    .min(100, "Minimum withdrawal amount is ₱100")
    .max(5_000_000, "Maximum withdrawal amount is ₱5,000,000"),
  channelCode: z.enum(["PH_GCASH", "PH_MAYA", "PH_BDO", "PH_BPI", "PH_UNIONBANK"]),
  accountNumber: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,25}$/, "Invalid account or mobile number format"),
});
