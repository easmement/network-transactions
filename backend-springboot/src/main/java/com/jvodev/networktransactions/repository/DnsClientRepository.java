package com.jvodev.networktransactions.repository;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

import com.jvodev.networktransactions.domain.DnsClient;

public interface DnsClientRepository extends JpaRepository<DnsClient, Long> {

    boolean existsByHostnameIgnoreCase(String hostname);

    boolean existsByHostnameIgnoreCaseAndIdNot(String hostname, Long id);

    List<DnsClient> findAllByOrderByHostnameAsc();
}
