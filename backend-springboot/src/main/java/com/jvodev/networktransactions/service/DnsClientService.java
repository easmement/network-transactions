package com.jvodev.networktransactions.service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.jvodev.networktransactions.domain.DnsClient;
import com.jvodev.networktransactions.repository.DnsClientRepository;
import com.jvodev.networktransactions.repository.NetworkTransactionRepository;
import com.jvodev.networktransactions.web.dto.Dtos.DnsClientDto;
import com.jvodev.networktransactions.web.dto.Dtos.DnsClientRequest;

@Service
@Transactional(readOnly = true)
public class DnsClientService {

    private final DnsClientRepository clients;
    private final NetworkTransactionRepository transactions;
    private final Clock clock;

    public DnsClientService(DnsClientRepository clients, NetworkTransactionRepository transactions, Clock clock) {
        this.clients = clients;
        this.transactions = transactions;
        this.clock = clock;
    }

    public List<DnsClientDto> findAll() {
        return clients.findAllByOrderByHostnameAsc().stream().map(DnsClientDto::from).toList();
    }

    public DnsClientDto findById(Long id) {
        return DnsClientDto.from(require(id));
    }

    @Transactional
    public DnsClientDto create(DnsClientRequest req) {
        if (clients.existsByHostnameIgnoreCase(req.hostname())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Hostname already exists: " + req.hostname());
        }
        DnsClient c = new DnsClient();
        c.setCreatedAt(LocalDateTime.now(clock));
        apply(c, req);
        return DnsClientDto.from(clients.save(c));
    }

    @Transactional
    public DnsClientDto update(Long id, DnsClientRequest req) {
        DnsClient c = require(id);
        if (clients.existsByHostnameIgnoreCaseAndIdNot(req.hostname(), id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Hostname already exists: " + req.hostname());
        }
        apply(c, req);
        return DnsClientDto.from(c);
    }

    /** Deletes the client together with all of its transactions. */
    @Transactional
    public void delete(Long id) {
        DnsClient c = require(id);
        transactions.deleteByClientId(id);
        clients.delete(c);
    }

    DnsClient require(Long id) {
        return clients.findById(id).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "DNS client " + id + " not found"));
    }

    private static void apply(DnsClient c, DnsClientRequest req) {
        c.setHostname(req.hostname().toLowerCase());
        c.setIpAddress(req.ipAddress());
        c.setDepartment(req.department());
        c.setLocation(req.location());
        c.setActive(req.active() == null || req.active());
    }
}
