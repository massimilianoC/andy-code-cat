import {
    CURRENT_PASSWORD_POLICY_VERSION,
    registerRequestSchema,
    type AccountRequestAcceptedDto,
    type RegisterRequestInput
} from "@andy-code-cat/contracts";
import type { User } from "../../domain/entities/User";
import type { UserRepository } from "../../domain/repositories/UserRepository";
import type { AccountEmails } from "../auth/AccountEmails";
import { accountMailWork, type AfterAnswer } from "../auth/AfterAnswer";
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
 */
export class RegisterUser {
    constructor(
        private readonly userRepository: UserRepository,
        private readonly accountEmails?: Pick<AccountEmails, "sendVerification" | "sendSignupExisting">,
        /** The development override (AUTH_BYPASS_EMAIL_VERIFICATION): new accounts start verified. */
        private readonly devBypassVerification: boolean = env.authBypassEmailVerification,
        /** Where the mail work runs: after the answer, so its timing does not tell the two paths apart. */
        private readonly later: Pick<AfterAnswer, "run"> = accountMailWork,
    ) { }

    async execute(rawInput: RegisterRequestInput): Promise<AccountRequestAcceptedDto> {
        const input = registerRequestSchema.parse(rawInput);
        const normalizedEmail = input.email.trim().toLowerCase();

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
                }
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
