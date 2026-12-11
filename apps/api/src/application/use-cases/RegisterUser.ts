import {
    ACCOUNT_ERROR_CODES,
    CURRENT_PASSWORD_POLICY_VERSION,
    registerRequestSchema,
    type AccountRequestAcceptedDto,
    type RegisterRequestInput
} from "@andy-code-cat/contracts";
import type { User } from "../../domain/entities/User";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { AccountEmails } from "../auth/AccountEmails";
import { accountMailWork, type AfterAnswer } from "../auth/AfterAnswer";
import { TERMS_NOT_ENFORCED, type PlatformTermsPolicy } from "../auth/PlatformTerms";
import { hashPassword } from "../../infra/security/password";
import { env } from "../../config";

const ACCEPTED: AccountRequestAcceptedDto = { accepted: true };

/**
 * Registration that reveals nothing about which addresses have an account
 * (SERVICE_PLANS_AND_PAYMENTS.md §2.2): the answer is always the same 202 body, and the password is
 * hashed on every path so a known address takes as long as a new one. A new address gets the
 * account and the verification e-mail; a known one gets "someone tried to register with your
 * address" instead (at most once a day); either mail is queued after the answer is sent. No project is created here: a new account starts from the
 * dashboard, where the first project comes from Vibe or from a template.
 *
 * While the installation enforces terms acceptance (§2.7), a registration that does not carry the
 * current terms and privacy versions is refused (400 TERMS_NOT_ACCEPTED) before the address is
 * looked up, so the refusal is the same for a new and a known address.
 */
export class RegisterUser {
    constructor(
        private readonly userRepository: UserRepository,
        private readonly accountEmails?: Pick<AccountEmails, "sendVerification" | "sendSignupExisting">,
        /** The development override (AUTH_BYPASS_EMAIL_VERIFICATION): new accounts start verified. */
        private readonly devBypassVerification: boolean = env.authBypassEmailVerification,
        /** Where the mail work runs: after the answer, so its timing does not tell the two paths apart. */
        private readonly later: Pick<AfterAnswer, "run"> = accountMailWork,
        /** Terms acceptance in force (PlatformConfig.terms); off unless the operator switched it on. */
        private readonly terms: PlatformTermsPolicy = TERMS_NOT_ENFORCED,
    ) { }

    async execute(rawInput: RegisterRequestInput): Promise<AccountRequestAcceptedDto> {
        const input = registerRequestSchema.parse(rawInput);
        const normalizedEmail = input.email.trim().toLowerCase();

        const terms = await this.terms.current();
        // A filled honeypot skips this check, so a bot gets the uniform 202 below, never a telling 400.
        if (terms.enforced && !input.hp && (input.termsVersion !== terms.termsVersion || input.privacyVersion !== terms.privacyVersion)) {
            throw Object.assign(new Error("Terms not accepted"), {
                statusCode: 400,
                code: ACCOUNT_ERROR_CODES.termsNotAccepted,
                userMessage: "Per registrarti accetta i Termini di servizio e l'Informativa privacy in vigore. Se la pagina era aperta da tempo, ricaricala.",
            });
        }

        // Hashed before anything else, on every path: the bcrypt cost dominates the timing.
        const passwordHash = await hashPassword(input.password);

        // Honeypot filled: the same answer as everyone, nothing created, nothing sent.
        if (input.hp) {
            console.warn("[auth] registration honeypot filled");
            return ACCEPTED;
        }

        const existing = await this.userRepository.findByEmail(normalizedEmail);
        if (existing) {
            this.notifyExisting(existing);
            return ACCEPTED;
        }

        let user: User;
        try {
            user = await this.userRepository.create({
                email: normalizedEmail,
                passwordHash,
                passwordPolicyVersion: CURRENT_PASSWORD_POLICY_VERSION,
                firstName: input.firstName,
                lastName: input.lastName,
                emailVerified: this.devBypassVerification,
                llmPreferences: {
                    defaultProvider: env.LLM_DEFAULT_PROVIDER
                },
                ...(terms.enforced ? {
                    termsAcceptance: { termsVersion: terms.termsVersion, privacyVersion: terms.privacyVersion, acceptedAt: new Date() },
                } : {}),
            });
        } catch (error) {
            // A concurrent registration of the same address won the unique index: answer as for a
            // known address.
            if ((error as { statusCode?: number }).statusCode === 409) {
                const winner = await this.userRepository.findByEmail(normalizedEmail);
                if (winner) this.notifyExisting(winner);
                return ACCEPTED;
            }
            throw error;
        }

        if (!user.emailVerified) {
            this.send(() => this.accountEmails?.sendVerification(user));
        }
        return ACCEPTED;
    }

    private notifyExisting(user: User): void {
        this.send(() => this.accountEmails?.sendSignupExisting(user));
    }

    /** A mail that cannot be queued never changes the answer (it would reveal the address). */
    private send(run: () => Promise<boolean> | undefined): void {
        if (!this.accountEmails) return;
        this.later.run(async () => run());
    }
}
