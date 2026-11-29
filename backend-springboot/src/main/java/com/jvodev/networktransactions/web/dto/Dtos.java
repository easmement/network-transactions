package com.jvodev.networktransactions.web.dto;

import java.time.LocalDateTime;
import java.util.List;

import org.springframework.data.domain.Page;

import com.jvodev.networktransactions.domain.DnsClient;
import com.jvodev.networktransactions.domain.NetworkTransaction;
import com.jvodev.networktransactions.domain.Protocol;
import com.jvodev.networktransactions.domain.TransactionStatus;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

/** Request/response records exposed by the REST API. */
public final class Dtos {

    private Dtos() {
    }

    /**
     * RFC 1123-ish hostname: dot-separated labels of letters, digits and hyphens. Possessive quantifiers
     * ({@code ?+}, {@code *+}) stop backtracking, so long inputs can't blow the regex engine's stack.
     */
    static final String HOSTNAME_REGEX =
            "^(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?+(?:\\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?+)*+$";

    // ---------- DNS clients ----------

    public record DnsClientDto(Long id, String hostname, String ipAddress, String department,
                               String location, boolean active, LocalDateTime createdAt) {
        public static DnsClientDto from(DnsClient c) {
            return new DnsClientDto(c.getId(), c.getHostname(), c.getIpAddress(), c.getDepartment(),
                    c.getLocation(), c.isActive(), c.getCreatedAt());
        }
    }

    public record DnsClientRequest(
            @NotBlank @Pattern(regexp = HOSTNAME_REGEX, message = "must be a valid DNS hostname") String hostname,
            @NotBlank @Size(max = 45) String ipAddress,
            @Size(max = 64) String department,
            @Size(max = 64) String location,
            Boolean active) {
    }

    // ---------- Network transactions ----------

    public record TransactionDto(Long id, Long clientId, String clientHostname, LocalDateTime timestamp,
                                 Protocol protocol, String destinationHost, String destinationIp,
                                 int destinationPort, long bytesSent, long bytesReceived, int latencyMs,
                                 TransactionStatus status) {
        public static TransactionDto from(NetworkTransaction t) {
            return new TransactionDto(t.getId(), t.getClient().getId(), t.getClient().getHostname(),
                    t.getTimestamp(), t.getProtocol(), t.getDestinationHost(), t.getDestinationIp(),
                    t.getDestinationPort(), t.getBytesSent(), t.getBytesReceived(), t.getLatencyMs(),
                    t.getStatus());
        }
    }

    public record TransactionRequest(
            @NotNull Long clientId,
            LocalDateTime timestamp,
            @NotNull Protocol protocol,
            @NotBlank @Pattern(regexp = HOSTNAME_REGEX, message = "must be a valid DNS hostname") String destinationHost,
            @Size(max = 45) String destinationIp,
            @Min(1) @Max(65535) int destinationPort,
            @PositiveOrZero long bytesSent,
            @PositiveOrZero long bytesReceived,
            @PositiveOrZero int latencyMs,
            @NotNull TransactionStatus status) {
    }

    // ---------- Shared / stats ----------

    public record PageResponse<T>(List<T> content, int page, int size, long totalElements, int totalPages) {
        public static <T> PageResponse<T> from(Page<T> p) {
            return new PageResponse<>(p.getContent(), p.getNumber(), p.getSize(), p.getTotalElements(),
                    p.getTotalPages());
        }
    }

    public record HourlyCount(LocalDateTime hour, long count) {
    }

    public record DashboardSummary(long clientCount, long transactionCount, long failureCount,
                                   long totalBytes, double averageLatencyMs) {
    }
}
