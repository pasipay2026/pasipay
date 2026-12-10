export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          phone_e164: string | null;
          role: "organizer" | "usher" | "admin" | "chief_admin";
          status: "active" | "suspended" | "locked";
          must_change_password: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          phone_e164?: string | null;
          role?: "organizer" | "usher" | "admin" | "chief_admin";
          status?: "active" | "suspended" | "locked";
          must_change_password?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["profiles"]["Insert"]>;
        Relationships: [];
      };
      organizer_payout_accounts: {
        Row: {
          id: string;
          organizer_id: string;
          legal_entity_type: "individual" | "registered_business";
          legal_name: string;
          nin_or_reg_number: string;
          ura_tin: string | null;
          kyc_status: "pending" | "verified" | "rejected" | "suspended";
          flutterwave_subaccount_id: string | null;
          payout_destination_type: "bank" | "mtn_momo" | "airtel_momo" | null;
          payout_account_name: string | null;
          payout_name_match_score: number | null;
          beneficial_ownership_uri: string | null;
          kyc_submitted_at: string | null;
          kyc_closed_at: string | null;
          kyc_retention_until: string | null;
          payout_bank_code: string;
          payout_branch_code: string | null;
          payout_account_masked: string;
          payout_destination_ciphertext: string | null;
          payout_destination_iv: string | null;
          payout_destination_auth_tag: string | null;
          identity_number_ciphertext: string | null;
          identity_number_iv: string | null;
          identity_number_auth_tag: string | null;
          ura_tin_ciphertext: string | null;
          ura_tin_iv: string | null;
          ura_tin_auth_tag: string | null;
          subaccount_provisioning_status: "not_started" | "in_progress" | "completed" | "failed";
          verified_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Pick<
          Database["public"]["Tables"]["organizer_payout_accounts"]["Row"],
          "organizer_id" | "legal_entity_type" | "legal_name" | "nin_or_reg_number" | "payout_bank_code" | "payout_account_masked"
        > & Partial<
          Omit<
            Database["public"]["Tables"]["organizer_payout_accounts"]["Row"],
            "id" | "created_at" | "updated_at" | "organizer_id" | "legal_entity_type" | "legal_name" | "nin_or_reg_number" | "payout_bank_code" | "payout_account_masked"
          >
        >;
        Update: Partial<
          Database["public"]["Tables"]["organizer_payout_accounts"]["Insert"]
        >;
        Relationships: [];
      };
      usher_assignments: {
        Row: {
          id: string;
          organizer_id: string;
          usher_id: string;
          event_id: string | null;
          status: "active" | "revoked";
          created_at: string;
          revoked_at: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["usher_assignments"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: Partial<
          Database["public"]["Tables"]["usher_assignments"]["Insert"]
        >;
        Relationships: [];
      };
      events: {
        Row: {
          id: string;
          organizer_id: string;
          name: string;
          description: string | null;
          venue: string;
          starts_at: string;
          ends_at: string | null;
          keyword: string | null;
          status: "draft" | "active" | "suspended" | "completed" | "cancelled";
          currency: string;
          gateway_fee_bearer: "organizer" | "buyer";
          created_at: string;
          updated_at: string;
          activated_at: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["events"]["Row"],
          "id" | "created_at" | "updated_at" | "gateway_fee_bearer"
        > & {
          id?: string;
          created_at?: string;
          updated_at?: string;
          gateway_fee_bearer?: "organizer" | "buyer";
        };
        Update: Partial<Database["public"]["Tables"]["events"]["Insert"]>;
        Relationships: [];
      };
      ticket_types: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          description: string | null;
          price_ugx: number;
          capacity: number;
          status: "active" | "paused";
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["ticket_types"]["Row"],
          "id" | "created_at" | "updated_at"
        > & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<
          Database["public"]["Tables"]["ticket_types"]["Insert"]
        >;
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          order_reference: string;
          event_id: string;
          buyer_phone_e164: string;
          buyer_name: string | null;
          security_code_hash: string;
          status:
            | "pending"
            | "paid"
            | "failed"
            | "expired"
            | "disputed"
            | "partially_refunded"
            | "refunded";
          subtotal_ugx: number;
          platform_fee_ugx: number;
          organizer_share_ugx: number;
          provider_fee_ugx: number;
          total_paid_ugx: number;
          idempotency_key: string | null;
          idempotency_request_hash: string | null;
          expires_at: string;
          fee_bearer: "buyer" | "organizer";
          disclosed_seller_name: string;
          created_at: string;
          paid_at: string | null;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["orders"]["Row"],
          "id" | "created_at" | "updated_at"
        > & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["orders"]["Insert"]>;
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          order_id: string | null;
          ticket_type_id: string;
          quantity: number;
          unit_price_ugx: number;
          line_total_ugx: number;
        };
        Insert: Omit<
          Database["public"]["Tables"]["order_items"]["Row"],
          "id"
        > & { id?: string };
        Update: Partial<Database["public"]["Tables"]["order_items"]["Insert"]>;
        Relationships: [];
      };
      payment_transactions: {
        Row: {
          id: string;
          order_id: string | null;
          provider: string;
          provider_transaction_id: string | null;
          provider_reference: string | null;
          flutterwave_subaccount_id: string | null;
          amount_ugx: number;
          status:
            | "initiated"
            | "pending"
            | "succeeded"
            | "failed"
            | "disputed"
            | "reversed"
            | "refunded";
          settlement_status:
            | "pending_t1"
            | "settled_split"
            | "failed_transfer"
            | "held_dispute";
          callback_payload: Json | null;
          created_at: string;
          updated_at: string;
          confirmed_at: string | null;
          settled_at: string | null;
          settlement_reference: string | null;
          kind: "ticket_sale" | "ticket_replacement";
          replacement_id: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["payment_transactions"]["Row"],
          "id" | "created_at" | "updated_at" | "settled_at" | "settlement_reference"
        > & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["payment_transactions"]["Row"]>;
        Relationships: [];
      };
      tickets: {
        Row: {
          id: string;
          ticket_code: string;
          order_id: string;
          order_item_id: string;
          event_id: string;
          ticket_type_id: string;
          holder_phone_e164: string;
          status: "active" | "used" | "replaced" | "refunded" | "cancelled";
          replaced_by_ticket_id: string | null;
          created_at: string;
          used_at: string | null;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["tickets"]["Row"],
          "id" | "created_at" | "updated_at"
        > & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["tickets"]["Insert"]>;
        Relationships: [];
      };
      check_ins: {
        Row: {
          id: string;
          ticket_id: string | null;
          event_id: string;
          usher_id: string | null;
          channel: "web" | "sms";
          result: "valid" | "already_used" | "not_found" | "unauthorized" | "system_error";
          request_id: string | null;
          created_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["check_ins"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: never;
        Relationships: [];
      };
      ticket_replacements: {
        Row: {
          id: string;
          old_ticket_id: string;
          new_ticket_id: string | null;
          requested_phone_e164: string;
          fee_ugx: number;
          payment_transaction_id: string | null;
          status: "requested" | "fee_pending" | "completed" | "rejected" | "failed";
          created_at: string;
          completed_at: string | null;
          expires_at: string | null;
          payer_phone_e164: string | null;
          channel: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["ticket_replacements"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: Partial<
          Database["public"]["Tables"]["ticket_replacements"]["Insert"]
        >;
        Relationships: [];
      };
      ledger_entries: {
        Row: {
          id: string;
          event_id: string | null;
          order_id: string | null;
          owner_type: "organizer" | "platform";
          owner_id: string | null;
          entry_type:
            | "sale_split_credit"
            | "agency_commission"
            | "provider_fee"
            | "provider_fee_recovery"
            | "agency_commission_refund"
            | "provider_fee_refund"
            | "dispute_debit"
            | "refund_debit"
            | "offset_adjustment"
            | "replacement_fee_credit";
          amount_ugx: number;
          reference_type: string;
          reference_id: string;
          created_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["ledger_entries"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: never;
        Relationships: [];
      };
      efris_commission_invoices: {
        Row: {
          id: string;
          order_id: string;
          event_id: string;
          order_reference: string;
          seller_legal_name: string;
          commission_amount_ugx: number;
          status: "pending" | "processing" | "submitted" | "failed";
          efris_reference: string | null;
          failure_code: string | null;
          attempt_count: number;
          next_attempt_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Pick<
          Database["public"]["Tables"]["efris_commission_invoices"]["Row"],
          "order_id" | "event_id" | "order_reference" | "seller_legal_name" | "commission_amount_ugx"
        > & Partial<
          Omit<
            Database["public"]["Tables"]["efris_commission_invoices"]["Row"],
            "id" | "order_id" | "event_id" | "order_reference" | "seller_legal_name" | "commission_amount_ugx"
          >
        >;
        Update: Partial<Database["public"]["Tables"]["efris_commission_invoices"]["Row"]>;
        Relationships: [];
      };
      payment_refund_requests: {
        Row: {
          id: string;
          payment_transaction_id: string;
          order_id: string;
          requester_id: string;
          amount_ugx: number;
          reason: string;
          status: "pending" | "submitted" | "completed" | "failed";
          provider_reference: string | null;
          created_at: string;
          updated_at: string;
          completed_at: string | null;
        };
        Insert: Pick<
          Database["public"]["Tables"]["payment_refund_requests"]["Row"],
          "payment_transaction_id" | "order_id" | "requester_id" | "amount_ugx" | "reason"
        > & Partial<
          Omit<
            Database["public"]["Tables"]["payment_refund_requests"]["Row"],
            "id" | "payment_transaction_id" | "order_id" | "requester_id" | "amount_ugx" | "reason"
          >
        >;
        Update: Partial<Database["public"]["Tables"]["payment_refund_requests"]["Row"]>;
        Relationships: [];
      };
      kyc_documents: {
        Row: {
          id: string;
          organizer_id: string;
          submission_id: string;
          doc_type: string;
          object_path: string;
          mime_type: string;
          byte_size: number;
          status: "submitted" | "rejected" | "verified" | "purged";
          submitted_at: string;
          purge_at: string | null;
          purged_at: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          review_note: string | null;
        };
        Insert: Pick<
          Database["public"]["Tables"]["kyc_documents"]["Row"],
          "organizer_id" | "submission_id" | "doc_type" | "object_path" | "mime_type" | "byte_size"
        > & Partial<
          Omit<
            Database["public"]["Tables"]["kyc_documents"]["Row"],
            "id" | "organizer_id" | "submission_id" | "doc_type" | "object_path" | "mime_type" | "byte_size"
          >
        >;
        Update: Partial<Database["public"]["Tables"]["kyc_documents"]["Insert"]>;
        Relationships: [];
      };
      sms_messages: {
        Row: {
          id: string;
          provider_message_id: string | null;
          direction: "inbound" | "outbound";
          phone_e164: string;
          message_type: string;
          related_order_id: string | null;
          related_ticket_id: string | null;
          status: string;
          failure_code: string | null;
          created_at: string;
          delivered_at: string | null;
          attempt_count: number;
          last_attempt_at: string | null;
          next_attempt_at: string | null;
          idempotency_key: string | null;
          reply_text: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["sms_messages"]["Row"],
          "id" | "created_at" | "attempt_count" | "last_attempt_at" | "next_attempt_at" | "idempotency_key" | "reply_text"
        > & {
          id?: string;
          created_at?: string;
          attempt_count?: number;
          last_attempt_at?: string | null;
          next_attempt_at?: string | null;
          idempotency_key?: string | null;
          reply_text?: string | null;
        };
        Update: Partial<
          Database["public"]["Tables"]["sms_messages"]["Insert"]
        >;
        Relationships: [];
      };
      flutterwave_webhook_events: {
        Row: {
          id: string;
          event_key: string;
          event_type: string;
          status: "processing" | "processed" | "failed";
          created_at: string;
          processed_at: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["flutterwave_webhook_events"]["Row"],
          "id" | "created_at" | "processed_at"
        > & { id?: string; created_at?: string };
        Update: Partial<Database["public"]["Tables"]["flutterwave_webhook_events"]["Row"]>;
        Relationships: [];
      };
      system_notifications: {
        Row: {
          id: string;
          severity: string;
          category: string;
          event_id: string | null;
          dedupe_key: string | null;
          message: string;
          status: string;
          created_at: string;
          resolved_at: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["system_notifications"]["Row"],
          "id" | "created_at" | "event_id" | "resolved_at"
        > & { id?: string; created_at?: string; event_id?: string | null; resolved_at?: string | null };
        Update: Partial<
          Database["public"]["Tables"]["system_notifications"]["Insert"]
        >;
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: string;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string;
          metadata: Json;
          created_at: string;
          request_id: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["audit_logs"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: never;
        Relationships: [];
      };
    };
    Views: {
      public_events: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          venue: string;
          starts_at: string;
          seller_legal_name: string;
          ticket_types: Json;
          gateway_fee_bearer: "organizer" | "buyer";
        };
        Relationships: [];
      };
    };
    Functions: {
      create_event_draft: {
        Args: {
          p_name: string;
          p_description: string | null;
          p_venue: string;
          p_starts_at: string;
          p_ticket_types: Json;
          p_gateway_fee_bearer: "organizer" | "buyer";
        };
        Returns: string;
      };
      create_event_draft_idempotent: {
        Args: {
          p_name: string;
          p_description: string | null;
          p_venue: string;
          p_starts_at: string;
          p_ticket_types: Json;
          p_gateway_fee_bearer: "organizer" | "buyer";
          p_idempotency_key: string;
        };
        Returns: string;
      };
      update_event_draft: {
        Args: {
          p_event_id: string;
          p_name: string;
          p_description: string | null;
          p_venue: string;
          p_starts_at: string;
          p_ticket_types: Json;
          p_gateway_fee_bearer: "organizer" | "buyer";
        };
        Returns: undefined;
      };
      complete_password_change: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      create_reserved_order: {
        Args: {
          p_event_id: string;
          p_buyer_phone_e164: string;
          p_buyer_name: string | null;
          p_security_code: string;
          p_items: Json;
          p_idempotency_key: string;
          p_channel?: "web" | "sms";
        };
        Returns: {
          order_id: string;
          order_reference: string;
          expires_at: string;
          subtotal_ugx: number;
          platform_fee_ugx: number;
          provider_fee_ugx: number;
          organizer_share_ugx: number;
          total_paid_ugx: number;
          disclosed_seller_name: string;
        }[];
      };
      fulfill_paid_order: {
        Args: {
          p_order_id: string;
          p_provider_transaction_id: string;
          p_provider_reference: string;
        };
        Returns: {
          already_fulfilled: boolean;
          ticket_count: number;
          order_reference: string;
        }[];
      };
      apply_payment_dispute: {
        Args: {
          p_payment_transaction_id: string;
          p_provider_reference: string;
          p_dispute_lost?: boolean;
        };
        Returns: boolean;
      };
      apply_full_payment_refund: {
        Args: {
          p_payment_transaction_id: string;
          p_provider_reference: string;
        };
        Returns: boolean;
      };
      apply_kyc_document_retention: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      expire_ticket_reservations: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      schedule_kyc_document_retention: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      request_ticket_replacement: {
        Args: {
          p_ticket_code: string;
          p_phone_e164: string;
          p_security_code: string;
        };
        Returns: {
          replacement_id: string;
          old_ticket_id: string;
          fee_ugx: number;
          expires_at: string;
          result: string;
        }[];
      };
      request_ticket_replacement_sms: {
        Args: {
          p_phone_e164: string;
          p_security_code: string;
        };
        Returns: {
          replacement_id: string | null;
          old_ticket_id: string | null;
          fee_ugx: number | null;
          expires_at: string | null;
          result: string;
        }[];
      };
      create_security_code_recovery_challenge: {
        Args: {
          p_order_reference: string;
          p_phone_e164: string;
          p_otp: string;
        };
        Returns: boolean;
      };
      confirm_security_code_recovery: {
        Args: {
          p_order_reference: string;
          p_phone_e164: string;
          p_otp: string;
          p_new_security_code: string;
        };
        Returns: string;
      };
      complete_ticket_replacement: {
        Args: {
          p_old_ticket_id: string;
          p_payment_transaction_id: string;
          p_request_id?: string | null;
        };
        Returns: {
          new_ticket_id: string;
          new_ticket_code: string;
          fee_ugx: number;
        }[];
      };
      check_ticket_sms: {
        Args: {
          p_ticket_code: string;
          p_phone_e164: string;
          p_security_code: string;
          p_request_id: string;
        };
        Returns: {
          ticket_id: string | null;
          event_id: string;
          ticket_type_name: string | null;
          result: string;
          security_code_matches: boolean;
        }[];
      };
      check_ticket: {
        Args: {
          p_ticket_code: string;
          p_event_id: string;
          p_channel: "web" | "sms";
          p_request_id?: string | null;
          p_usher_id?: string | null;
        };
        Returns: {
          ticket_id: string | null;
          event_id: string;
          ticket_type_name: string | null;
          result:
            | "valid"
            | "already_used"
            | "not_found"
            | "unauthorized"
            | "system_error";
        }[];
      };
      get_event_revenue: {
        Args: { p_event_id: string };
        Returns: {
          gross_face_value_ugx: string;
          platform_commission_ugx: string;
          provider_fee_ugx: string;
          organizer_net_allocated_ugx: string;
          organizer_net_settled_ugx: string;
        }[];
      };
      get_organizer_dashboard: {
        Args: Record<PropertyKey, never>;
        Returns: {
          event_count: number;
          active_event_count: number;
          issued_ticket_count: number;
          used_ticket_count: number;
          recent_events: Json;
        }[];
      };
      check_ticket_with_code: {
        Args: {
          p_ticket_code: string;
          p_event_id: string;
          p_security_code: string;
        };
        Returns: {
          ticket_id: string | null;
          event_id: string;
          ticket_type_name: string | null;
          result: string;
          security_code_matches: boolean;
        }[];
      };
      consume_api_rate_limit: {
        Args: {
          p_key_hash: string;
          p_max_requests: number;
          p_window_seconds: number;
        };
        Returns: boolean;
      };
      get_public_order_status: {
        Args: { p_reference: string };
        Returns: {
          order_reference: string;
          status: string;
          total_paid_ugx: number;
          created_at: string;
          paid_at: string | null;
        }[];
      };
      get_ledger_totals: {
        Args: { p_event_id?: string | null };
        Returns: { entry_type: string; total_ugx: string }[];
      };
      get_payment_records: {
        Args: {
          p_event_id?: string | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: {
          transaction_id: string;
          order_reference: string;
          event_id: string;
          event_name: string;
          amount_ugx: number;
          status: string;
          settlement_status: string;
          created_at: string;
          confirmed_at: string | null;
        }[];
      };
      assign_invited_usher: {
        Args: {
          p_actor_id: string;
          p_event_id: string;
          p_usher_id: string;
          p_request_id: string;
        };
        Returns: undefined;
      };
      assign_invited_admin: {
        Args: {
          p_actor_id: string;
          p_admin_id: string;
          p_request_id: string;
        };
        Returns: undefined;
      };
      update_admin_account: {
        Args: {
          p_admin_id: string;
          p_role: string;
          p_status: string;
          p_request_id: string;
        };
        Returns: undefined;
      };
      resolve_system_notification: {
        Args: { p_notification_id: string; p_request_id: string };
        Returns: undefined;
      };
      revoke_organizer_usher: {
        Args: { p_assignment_id: string; p_request_id: string };
        Returns: undefined;
      };
      update_organizer_kyc_status: {
        Args: { p_organizer_id: string; p_status: string; p_request_id: string };
        Returns: undefined;
      };
    };
    Enums: {
      user_role: "organizer" | "usher" | "admin" | "chief_admin";
      profile_status: "active" | "suspended" | "locked";
    };
  };
};
