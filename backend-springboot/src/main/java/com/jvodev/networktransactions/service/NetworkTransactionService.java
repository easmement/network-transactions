package com.jvodev.networktransactions.service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import com.jvodev.networktransactions.domain.NetworkTransaction;
import com.jvodev.networktransactions.domain.Protocol;
import com.jvodev.networktransactions.domain.TransactionStatus;
import com.jvodev.networktransactions.repository.DnsClientRepository;
import com.jvodev.networktransactions.repository.NetworkTransactionRepository;
import com.jvodev.networktransactions.web.dto.Dtos.DashboardSummary;
import com.jvodev.networktransactions.web.dto.Dtos.HourlyCount;
import com.jvodev.networktransactions.web.dto.Dtos.PageResponse;
import com.jvodev.networktransactions.web.dto.Dtos.TransactionDto;
import com.jvodev.networktransactions.web.dto.Dtos.TransactionRequest;

@Service
@Transactional(readOnly = true)
public class NetworkTransactionService {

    private final NetworkTransactionRepository transactions;
    private final DnsClientRepository clients;
    private final DnsClientService clientService;
    private final Clock clock;

    public NetworkTransactionService(NetworkTransactionRepository transactions, DnsClientRepository clients,
                                     DnsClientService clientService, Clock clock) {
        this.transactions = transactions;
        this.clients = clients;
        this.clientService = clientService;
        this.clock = clock;
    }

    public PageResponse<TransactionDto> search(Long clientId, TransactionStatus status, Protocol protocol,
                                               String destination, Pageable pageable) {
        Specification<NetworkTransaction> spec = (root, query, cb) -> cb.conjunction();
        if (clientId != null) {
            spec = spec.and((root, q, cb) -> cb.equal(root.get("client").get("id"), clientId));
        }
        if (status != null) {
            spec = spec.and((root, q, cb) -> cb.equal(root.get("status"), status));
        }
        if (protocol != null) {
            spec = spec.and((root, q, cb) -> cb.equal(root.get("protocol"), protocol));
        }
        if (StringUtils.hasText(destination)) {
            String like = "%" + destination.toLowerCase() + "%";
            spec = spec.and((root, q, cb) -> cb.like(cb.lower(root.get("destinationHost")), like));
        }
        return PageResponse.from(transactions.findAll(spec, pageable).map(TransactionDto::from));
    }

    public TransactionDto findById(Long id) {
        return TransactionDto.from(require(id));
    }

    @Transactional
    public TransactionDto create(TransactionRequest req) {
        NetworkTransaction t = new NetworkTransaction();
        apply(t, req);
        return TransactionDto.from(transactions.save(t));
    }

    @Transactional
    public TransactionDto update(Long id, TransactionRequest req) {
        NetworkTransaction t = require(id);
        apply(t, req);
        return TransactionDto.from(t);
    }

    @Transactional
    public void delete(Long id) {
        transactions.delete(require(id));
    }

    /**
     * Request counts per hour for the last {@code hours} hours (oldest first), with empty hours filled with 0.
     */
    public List<HourlyCount> requestsPerHour(int hours, Long clientId) {
        LocalDateTime currentHour = LocalDateTime.now(clock).truncatedTo(ChronoUnit.HOURS);
        LocalDateTime from = currentHour.minusHours(hours - 1L);

        Map<LocalDateTime, Long> counts = transactions.findTimestampsSince(from, clientId).stream()
                .collect(Collectors.groupingBy(ts -> ts.truncatedTo(ChronoUnit.HOURS), TreeMap::new,
                        Collectors.counting()));

        List<HourlyCount> result = new ArrayList<>(hours);
        for (LocalDateTime h = from; !h.isAfter(currentHour); h = h.plusHours(1)) {
            result.add(new HourlyCount(h, counts.getOrDefault(h, 0L)));
        }
        return result;
    }

    public DashboardSummary summary() {
        return new DashboardSummary(clients.count(), transactions.count(), transactions.countFailures(),
                transactions.sumBytes(), Math.round(transactions.averageLatency() * 10) / 10.0);
    }

    private NetworkTransaction require(Long id) {
        return transactions.findById(id).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Transaction " + id + " not found"));
    }

    private void apply(NetworkTransaction t, TransactionRequest req) {
        t.setClient(clientService.require(req.clientId()));
        t.setTimestamp(req.timestamp() != null ? req.timestamp() : LocalDateTime.now(clock));
        t.setProtocol(req.protocol());
        t.setDestinationHost(req.destinationHost().toLowerCase());
        t.setDestinationIp(req.destinationIp());
        t.setDestinationPort(req.destinationPort());
        t.setBytesSent(req.bytesSent());
        t.setBytesReceived(req.bytesReceived());
        t.setLatencyMs(req.latencyMs());
        t.setStatus(req.status());
    }
}
